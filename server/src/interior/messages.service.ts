import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import type { Approval, Message } from '@prisma/client';
import {
  MSG_KINDS,
  MSG_MAX_BYTES,
  companyAccountLine,
  msgBytes,
  type CustomerNoticeKind,
  type MsgKind,
  type MsgStatusKey,
} from '@the-besir/shared';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import {
  decryptField,
  encryptField,
  maskPhone,
  normalizePhone,
} from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { BillingService } from './billing.service';
import { CompanyService } from './company.service';
import { EstimateLinkService } from './estimate-link.service';
import { EstimatesService } from './estimates.service';
import { PunchService, punchLine } from './punch.service';
import { CareService } from './care.service';
import type { SendMessageDto } from './messages.dto';
import { sendSms, solapiReady } from './solapi.client';

const RANK = { NONE: 0, READ: 1, WRITE: 2 } as const;
const DAY = 86_400_000;
const KST = 9 * 3_600_000;
const kstToday = () =>
  new Date(new Date(Date.now() + KST).toISOString().slice(0, 10));
/** 12/23(화) */
const md = (d: Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.month}/${p.day}(${p.weekday})`;
};
const mdLong = (d: Date) =>
  new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(d);
const hm = (d: Date) =>
  new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
const won = (n: number) => n.toLocaleString('ko-KR');

/** 받는 사람 + 초안. phone 은 서버 안에서만 쓴다 */
interface Target {
  projectId: string | null;
  toName: string;
  phone: string | null;
  text: string;
}

/**
 * 문자 (솔라피). 회차 · 현장 · 업체 · A/S 에서 초안을 만들고, 고쳐서
 * - 솔라피 키가 서버에 있으면 승인함(message.send)에 올려 승인되면 보낸다
 * - 없거나 직접 보냈으면 '직접 보냈어요'로 기록만 한다
 * 실행기는 승인 항목의 refId 로 문자를 찾고, 그 문자의 요청이 맞는지 본다. 받는 번호는 화면에 가린 것만.
 */
@Injectable()
export class MessagesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
    private readonly company: CompanyService,
    private readonly links: EstimateLinkService,
    private readonly estimates: EstimatesService,
    private readonly care: CareService,
    private readonly punch: PunchService,
  ) {}

  onModuleInit() {
    this.approvals.registerHandler('message.send', (a) => this.deliver(a));
  }

  private need(u: AuthUser, kind: MsgKind) {
    const menu = MSG_KINDS[kind].menu;
    if (RANK[u.access[menu] ?? 'NONE'] < RANK.WRITE)
      throw new ForbiddenException('이 문자를 보낼 권한이 없어요.');
  }

  private async shareUrl(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { shareOn: true, shareTokenEnc: true },
    });
    const base = process.env.PORTAL_URL?.replace(/\/$/, '');
    const tok = p?.shareOn ? decryptField(p.shareTokenEnc) : null;
    return base && tok ? `${base}/p/${tok}` : null;
  }

  private async target(kind: MsgKind, ref: string): Promise<Target> {
    const co = await this.company.get();
    const head = `[${co.name}]`;
    if (kind.startsWith('cust.')) return this.customerTarget(kind, ref, head);
    if (kind === 'pay.notice') {
      const m = await this.prisma.paymentMilestone.findUnique({
        where: { id: ref },
        select: {
          id: true,
          label: true,
          projectId: true,
          project: {
            select: {
              name: true,
              lead: { select: { name: true, phoneEnc: true } },
            },
          },
        },
      });
      if (!m) throw new NotFoundException('수금 회차를 찾지 못했어요.');
      const b = await this.billing.detail(m.projectId);
      const row = b.milestones.find((x) => x.id === m.id);
      const left = row ? Math.max(0, row.amount - row.paid) : 0;
      if (!row || left <= 0)
        throw new BadRequestException('이미 다 받은 회차예요.');
      const name = m.project.lead?.name ?? '고객';
      const url = await this.shareUrl(m.projectId);
      const acc = companyAccountLine(co);
      const lines = [
        `${head} ${name}님, 안녕하세요.`,
        `${m.project.name} ${row.label} 안내드립니다.`,
        '',
        `금액: ${won(left)}원 (VAT 포함)`,
        row.dueDate ? `기한: ${mdLong(new Date(row.dueDate))}까지` : '',
        acc ? `입금 계좌: ${acc}` : '',
        url ? `\n결제 일정은 고객 페이지에서도 보실 수 있어요.\n${url}` : '',
      ];
      return {
        projectId: m.projectId,
        toName: name,
        phone: decryptField(m.project.lead?.phoneEnc),
        text: lines.filter((l, i) => l || i === 2).join('\n'),
      };
    }
    if (kind === 'estimate.link') {
      const e = await this.prisma.estimate.findUnique({
        where: { id: ref },
        select: {
          title: true,
          date: true,
          lead: { select: { name: true, phoneEnc: true } },
        },
      });
      if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
      const url = await this.links.liveUrl(ref);
      if (!url)
        throw new BadRequestException(
          process.env.PORTAL_URL
            ? '견적 링크가 꺼져 있어요. 먼저 켜 주세요.'
            : '서버에 PORTAL_URL 이 없어 링크를 만들 수 없어요.',
        );
      const valid = new Date(e.date.getTime() + co.validDays * DAY);
      return {
        projectId: null,
        toName: e.lead.name,
        phone: decryptField(e.lead.phoneEnc),
        text: [
          `${head} ${e.lead.name}님, 안녕하세요.`,
          `요청하신 ${e.title} 견적서를 보내드립니다.`,
          url,
          `견적 유효 기간: ${mdLong(valid)}까지`,
          '궁금한 점은 이 번호로 편하게 연락 주세요.',
        ].join('\n'),
      };
    }
    if (kind === 'share.link') {
      const p = await this.prisma.project.findUnique({
        where: { id: ref },
        select: {
          name: true,
          lead: { select: { name: true, phoneEnc: true } },
        },
      });
      if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
      const url = await this.shareUrl(ref);
      if (!url)
        throw new BadRequestException(
          process.env.PORTAL_URL
            ? '고객 페이지 링크가 꺼져 있어요. 먼저 켜 주세요.'
            : '서버에 PORTAL_URL 이 없어 링크를 만들 수 없어요.',
        );
      const name = p.lead?.name ?? '고객';
      return {
        projectId: ref,
        toName: name,
        phone: decryptField(p.lead?.phoneEnc),
        text: [
          `${head} ${name}님, 안녕하세요.`,
          `${p.name} 공사 진행 상황을 보실 수 있는 고객 페이지예요.`,
          url,
          '공정 · 현장 사진 · 마감재 · 결제 일정을 여기서 확인하실 수 있어요.',
        ].join('\n'),
      };
    }
    if (kind === 'survey.link') {
      const sv = await this.prisma.survey.findUnique({
        where: { id: ref },
        select: {
          status: true,
          projectId: true,
          project: {
            select: {
              name: true,
              lead: { select: { name: true, phoneEnc: true } },
            },
          },
        },
      });
      if (!sv) throw new NotFoundException('만족도 조사를 찾지 못했어요.');
      if (sv.status !== 'OPEN')
        throw new BadRequestException('손님이 이미 답한 조사예요.');
      const url = await this.shareUrl(sv.projectId);
      if (!url)
        throw new BadRequestException(
          process.env.PORTAL_URL
            ? '고객 페이지 링크가 꺼져 있어요. 먼저 켜 주세요.'
            : '서버에 PORTAL_URL 이 없어 링크를 만들 수 없어요.',
        );
      const name = sv.project.lead?.name ?? '고객';
      return {
        projectId: sv.projectId,
        toName: name,
        phone: decryptField(sv.project.lead?.phoneEnc),
        text: [
          `${head} ${name}님, 안녕하세요.`,
          `${sv.project.name} 공사를 맡겨 주셔서 감사합니다.`,
          '공사는 만족스러우셨나요? 1분이면 끝나는 짧은 설문으로 알려 주시면 더 나은 시공에 꼭 반영할게요.',
          `${url}#survey`,
        ].join('\n'),
      };
    }
    if (kind === 'week.report') {
      const r = await this.prisma.weekReport.findUnique({
        where: { id: ref },
        select: {
          status: true,
          text: true,
          projectId: true,
          project: {
            select: { lead: { select: { name: true, phoneEnc: true } } },
          },
        },
      });
      if (!r) throw new NotFoundException('주간 보고를 찾지 못했어요.');
      if (r.status !== 'PUBLISHED')
        throw new BadRequestException(
          '주간 보고를 먼저 고객 페이지에 올려 주세요.',
        );
      const url = await this.shareUrl(r.projectId);
      if (!url)
        throw new BadRequestException(
          process.env.PORTAL_URL
            ? '고객 페이지 링크가 꺼져 있어요. 먼저 켜 주세요.'
            : '서버에 PORTAL_URL 이 없어 링크를 만들 수 없어요.',
        );
      return {
        projectId: r.projectId,
        toName: r.project.lead?.name ?? '고객',
        phone: decryptField(r.project.lead?.phoneEnc),
        text: `${r.text}\n\n주간 보고 · 사진 보기\n${url}`,
      };
    }
    if (kind === 'vendor.schedule') {
      const v = await this.prisma.vendor.findUnique({
        where: { id: ref },
        select: { name: true, contactName: true, phoneEnc: true },
      });
      if (!v) throw new NotFoundException('협력업체를 찾지 못했어요.');
      const tasks = await this.upcomingTasks(ref);
      if (!tasks.length)
        throw new BadRequestException('앞으로 2주 안에 이 업체 공정이 없어요.');
      const lines = tasks.map((t) => {
        const s = md(t.startDate);
        const e = md(t.endDate);
        const where = t.project.address || t.project.name;
        return `· ${s === e ? s : `${s}~${e}`} ${where} ${t.name}`;
      });
      return {
        projectId: null,
        toName: v.contactName || v.name,
        phone: decryptField(v.phoneEnc),
        text: [
          `${head} ${v.name} 앞으로 2주 공정 안내드립니다.`,
          '',
          ...lines,
          '',
          '일정이 어려우시면 미리 연락 부탁드려요.',
        ].join('\n'),
      };
    }
    if (kind === 'punch.vendor') {
      const x = await this.punch.vendorItems(ref);
      const where = x.project.address || x.project.name;
      return {
        projectId: x.projectId,
        toName: x.vendor.contactName || x.vendor.name,
        phone: decryptField(x.vendor.phoneEnc),
        text: [
          `${head} ${x.vendor.name} 손볼 곳 안내드립니다.`,
          `현장: ${where}`,
          '',
          ...x.items.map(
            (i) =>
              `${punchLine(i)}${i.dueDate ? ` (${Number(i.dueDate.slice(5, 7))}.${Number(i.dueDate.slice(8, 10))}까지)` : ''}`,
          ),
          '',
          '처리하시면 사진과 함께 알려 주세요.',
        ].join('\n'),
      };
    }
    if (kind === 'care.notice') {
      const c = await this.prisma.careTask.findUnique({
        where: { id: ref },
        select: {
          kind: true,
          status: true,
          until: true,
          projectId: true,
          project: {
            select: {
              name: true,
              lead: { select: { name: true, phoneEnc: true } },
            },
          },
        },
      });
      if (!c) throw new NotFoundException('사후 관리 할 일을 찾지 못했어요.');
      const name = c.project.lead?.name ?? '고객';
      const url = await this.shareUrl(c.projectId);
      const until = c.until
        ? `${c.until.getUTCFullYear()}년 ${c.until.getUTCMonth() + 1}월 ${c.until.getUTCDate()}일`
        : '';
      const asLine = url
        ? `불편한 곳은 고객 페이지 'A/S 접수'에 사진과 함께 남겨 주시거나 이 번호로 연락 주세요.\n${url}`
        : '불편한 곳은 이 번호로 편하게 연락 주세요.';
      const body =
        c.kind === 'call.1m'
          ? [
              `${head} ${name}님, 안녕하세요.`,
              '새 집에서 한 달 잘 지내셨나요? 생활해 보시니 불편하거나 손볼 곳은 없으신지 여쭤봐요.',
              asLine,
              '만족하셨다면 네이버 리뷰 한 줄이 저희에게 큰 힘이 돼요. 감사합니다.',
            ]
          : c.kind === 'visit.1y'
            ? [
                `${head} ${name}님, 안녕하세요.`,
                `공사를 마친 지 곧 1년이에요. 일반 공종 하자 보증이 ${until}까지예요.`,
                '보증이 끝나기 전에 무료 점검 방문을 해 드리려 해요. 편한 날짜를 알려 주세요.',
                asLine,
              ]
            : [
                `${head} ${name}님, 안녕하세요.`,
                `설비 · 욕실(방수) 하자 보증이 ${until}까지예요.`,
                '누수 · 배수 · 실리콘 등 점검이 필요하시면 보증 기간 안에 알려 주세요.',
                asLine,
              ];
      return {
        projectId: c.projectId,
        toName: name,
        phone: decryptField(c.project.lead?.phoneEnc),
        text: body.join('\n'),
      };
    }
    // as.visit
    const t = await this.prisma.asTicket.findUnique({
      where: { id: ref },
      select: {
        title: true,
        visitAt: true,
        status: true,
        reporterName: true,
        reporterPhoneEnc: true,
        projectId: true,
        project: {
          select: { lead: { select: { name: true, phoneEnc: true } } },
        },
      },
    });
    if (!t) throw new NotFoundException('A/S 를 찾지 못했어요.');
    if (!t.visitAt || t.status === 'DONE' || t.status === 'CANCELED')
      throw new BadRequestException(
        '방문 일시가 잡힌 A/S 만 안내할 수 있어요.',
      );
    const own = !!t.reporterPhoneEnc;
    const name =
      (own ? t.reporterName : null) ?? t.project.lead?.name ?? '고객';
    return {
      projectId: t.projectId,
      toName: name,
      phone: decryptField(own ? t.reporterPhoneEnc : t.project.lead?.phoneEnc),
      text: [
        `${head} ${name}님, 안녕하세요.`,
        `접수하신 A/S(${t.title}) 방문 일정 안내드립니다.`,
        `방문: ${mdLong(t.visitAt)} ${hm(t.visitAt)}`,
        '시간 변경이 필요하시면 이 번호로 연락 주세요.',
      ].join('\n'),
    };
  }

  /** 손님 자동 안내 초안 (공정 시작 · 품질 점검 · 손볼 곳 처리 · 준공 확인 요청) */
  private async customerTarget(
    kind: MsgKind,
    ref: string,
    head: string,
  ): Promise<Target> {
    const proj = {
      select: {
        id: true,
        name: true,
        lead: { select: { name: true, phoneEnc: true } },
      },
    } as const;
    let p: {
      id: string;
      name: string;
      lead: { name: string; phoneEnc: string | null } | null;
    } | null = null;
    let body: string[] = [];
    let link = '';
    if (kind === 'cust.task') {
      const t = await this.prisma.scheduleTask.findUnique({
        where: { id: ref },
        select: { projectId: true, startDate: true, project: proj },
      });
      if (!t) throw new NotFoundException('공정을 찾지 못했어요.');
      p = t.project;
      // 같은 날 시작하는 공정은 한 문자에
      const same = await this.prisma.scheduleTask.findMany({
        where: { projectId: t.projectId, startDate: t.startDate, done: false },
        orderBy: { sort: 'asc' },
        select: { name: true },
      });
      const names = [...new Set(same.map((x) => x.name))].join(' · ');
      body = [
        `${mdLong(t.startDate)}부터 ${names} 공사를 시작해요.`,
        '작업 중 소음이나 자재 반입이 있을 수 있어요. 불편하신 점은 이 번호로 연락 주세요.',
      ];
      link = '전체 공정은 고객 페이지에서 보실 수 있어요.';
    } else if (kind === 'cust.inspect') {
      const ins = await this.prisma.inspection.findUnique({
        where: { id: ref },
        select: {
          title: true,
          status: true,
          shared: true,
          items: true,
          project: proj,
        },
      });
      if (!ins) throw new NotFoundException('점검표를 찾지 못했어요.');
      if (ins.status !== 'DONE' || !ins.shared)
        throw new BadRequestException(
          '끝내고 고객 페이지에 보이기로 한 점검표만 안내해요.',
        );
      p = ins.project;
      const items = ins.items as { result: string | null }[];
      const fix = items.filter((i) => i.result === 'fix').length;
      const ok = items.filter((i) => i.result === 'ok').length;
      body = [
        `${ins.title} 공사 품질 점검을 마쳤어요.`,
        `확인 항목 ${items.length}개 중 이상 없음 ${ok}개${fix ? `, 고칠 것 ${fix}개는 손볼 곳으로 처리해 드려요` : ''}.`,
      ];
      link = '점검 항목과 사진은 고객 페이지에서 보실 수 있어요.';
    } else if (kind === 'cust.punch') {
      const it = await this.prisma.punchItem.findUnique({
        where: { id: ref },
        select: {
          no: true,
          location: true,
          content: true,
          status: true,
          source: true,
          project: proj,
        },
      });
      if (!it) throw new NotFoundException('손볼 곳을 찾지 못했어요.');
      if (it.status !== 'DONE')
        throw new BadRequestException('처리한 손볼 곳만 안내해요.');
      if (it.source !== 'customer')
        throw new BadRequestException('손님이 남긴 손볼 곳만 안내해요.');
      p = it.project;
      const what = `${it.location ? `${it.location} · ` : ''}${it.content}`;
      body = [
        `남겨 주신 손볼 곳 #${it.no} 처리를 마쳤어요.`,
        `(${what.length > 40 ? `${what.slice(0, 40)}…` : what})`,
      ];
      link = '처리 사진은 고객 페이지에서 보실 수 있어요.';
    } else if (kind === 'cust.completion') {
      const c = await this.prisma.completion.findUnique({
        where: { id: ref },
        select: { status: true, project: proj },
      });
      if (!c) throw new NotFoundException('준공 확인을 찾지 못했어요.');
      if (c.status !== 'REQUESTED')
        throw new BadRequestException('확인을 기다리는 준공 확인만 안내해요.');
      p = c.project;
      body = [
        `${p.name} 공사를 마쳤어요. 그동안 감사했습니다.`,
        "고객 페이지 '준공 확인'에서 정산 · 하자 보증 내용을 보시고 확인(서명) 부탁드려요.",
      ];
      link = '';
    } else throw new BadRequestException('모르는 안내예요.');
    const url = await this.shareUrl(p.id);
    if (kind === 'cust.completion' && !url)
      throw new BadRequestException(
        '고객 페이지 링크가 꺼져 있어요. 먼저 켜 주세요.',
      );
    const name = p.lead?.name ?? '고객';
    return {
      projectId: p.id,
      toName: name,
      phone: decryptField(p.lead?.phoneEnc),
      text: [
        `${head} ${name}님, 안녕하세요.`,
        ...(kind === 'cust.completion' ? [] : [`${p.name} 안내드려요.`]),
        ...body,
        ...(url ? [link ? `${link}\n${url}` : url] : []),
      ].join('\n'),
    };
  }

  /**
   * 손님 자동 안내: 현장에서 켜 둔 안내면 초안을 만들어 승인함에 올린다(사람이 승인해야 나간다).
   * 같은 일(kind · ref)로는 한 번만. 꺼져 있거나 번호 · 솔라피 키가 없으면 만들지 않고 까닭을 돌려준다.
   */
  async autoDraft(
    kind: CustomerNoticeKind,
    ref: string,
    by: string,
    opts: { quiet?: boolean } = {},
  ): Promise<{ made: boolean; reason?: string; messageId?: string }> {
    try {
      const t = await this.target(kind, ref);
      if (!t.projectId) return { made: false, reason: '현장 없음' };
      const p = await this.prisma.project.findUnique({
        where: { id: t.projectId },
        select: { notifyOn: true, notifyKinds: true },
      });
      if (!p?.notifyOn) return { made: false, reason: '자동 안내 꺼짐' };
      if (!p.notifyKinds.includes(kind))
        return { made: false, reason: '이 안내 꺼짐' };
      if (!t.phone || !/^0\d{8,10}$/.test(t.phone))
        return { made: false, reason: '손님 번호 없음' };
      if (!solapiReady()) return { made: false, reason: '솔라피 키 없음' };
      const had = await this.prisma.message.count({
        where: { kind, refId: ref },
      });
      if (had) return { made: false, reason: '이미 만든 안내' };
      const m = await this.prisma.message.create({
        data: {
          kind,
          refId: ref,
          projectId: t.projectId,
          toName: t.toName,
          toEnc: encryptField(t.phone),
          toMask: maskPhone(t.phone)!,
          text: t.text,
          by: by.startsWith('routine:') ? null : by,
        },
      });
      const a = await this.approvals.request({
        kind: 'message.send',
        title: `${MSG_KINDS[kind].label} 문자: ${t.toName} (${m.toMask})`,
        payload: {
          messageId: m.id,
          kind,
          to: m.toMask,
          toName: t.toName,
          text: t.text,
          auto: true,
        },
        refType: 'Message',
        refId: m.id,
        requestedBy: by,
        quiet: opts.quiet,
      });
      await this.prisma.message.update({
        where: { id: m.id },
        data: { approvalId: a.id },
      });
      await this.audit.log({
        actor: null,
        action: 'message.auto',
        target: 'Message',
        targetId: m.id,
        diff: { kind, ref, to: m.toMask, by },
      });
      return { made: true, messageId: m.id };
    } catch (e) {
      return { made: false, reason: (e as Error).message };
    }
  }

  /** 현장 '손님 자동 안내' 설정 · 최근 자동 안내 */
  async noticeSettings(u: AuthUser, projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        notifyOn: true,
        notifyKinds: true,
        shareOn: true,
        lead: { select: { name: true, phoneEnc: true } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const phone = decryptField(p.lead?.phoneEnc);
    const ms = await this.prisma.message.findMany({
      where: { projectId, kind: { startsWith: 'cust.' } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const as = await this.prisma.approval.findMany({
      where: {
        id: { in: ms.flatMap((m) => (m.approvalId ? [m.approvalId] : [])) },
      },
    });
    return {
      notifyOn: p.notifyOn,
      notifyKinds: p.notifyKinds,
      shareOn: p.shareOn,
      toName: p.lead?.name ?? null,
      toMask: phone ? maskPhone(phone) : null,
      ready: solapiReady(),
      recent: ms.map((m) => ({
        id: m.id,
        kind: m.kind,
        text: m.text,
        status: this.state(
          m,
          as.find((a) => a.id === m.approvalId),
        ),
        createdAt: m.createdAt.toISOString(),
        sentAt: m.sentAt?.toISOString() ?? null,
      })),
    };
  }

  async setNotice(
    u: AuthUser,
    projectId: string,
    d: { notifyOn?: boolean; notifyKinds?: string[] },
  ) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    await this.prisma.project.update({
      where: { id: projectId },
      data: {
        ...(d.notifyOn !== undefined ? { notifyOn: d.notifyOn } : {}),
        ...(d.notifyKinds ? { notifyKinds: [...new Set(d.notifyKinds)] } : {}),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'project.notice',
      target: 'Project',
      targetId: projectId,
      diff: d,
    });
    return this.noticeSettings(u, projectId);
  }

  /** 오늘부터 14일 안에 걸친, 아직 안 끝난 공정 (준공 · A/S 현장 제외) */
  private upcomingTasks(vendorId: string) {
    const today = kstToday();
    return this.prisma.scheduleTask.findMany({
      where: {
        vendorId,
        done: false,
        endDate: { gte: today },
        startDate: { lte: new Date(today.getTime() + 13 * DAY) },
        project: { status: { in: ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] } },
      },
      select: {
        name: true,
        startDate: true,
        endDate: true,
        project: { select: { name: true, address: true } },
      },
      orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
      take: 30,
    });
  }

  private state(m: Message, a?: Approval | null): MsgStatusKey {
    if (m.status === 'SENT') return 'SENT';
    if (!a) return 'REJECTED';
    if (a.status === 'PENDING') return 'PENDING';
    if (a.status === 'APPROVED') return 'APPROVED';
    if (a.status === 'EXECUTED') return 'SENT';
    if (a.status === 'FAILED') return 'FAILED';
    return 'REJECTED';
  }

  private async rows(where: { kind: string; refId: string }) {
    const ms = await this.prisma.message.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    const ids = ms.flatMap((m) => (m.approvalId ? [m.approvalId] : []));
    const as = await this.prisma.approval.findMany({
      where: { id: { in: ids } },
    });
    const byId = new Map(as.map((a) => [a.id, a]));
    const users = await this.prisma.user.findMany({
      where: { id: { in: ms.flatMap((m) => (m.by ? [m.by] : [])) } },
      select: { id: true, name: true },
    });
    const uName = new Map(users.map((x) => [x.id, x.name]));
    return ms.map((m) => {
      const a = m.approvalId ? byId.get(m.approvalId) : null;
      return {
        id: m.id,
        toName: m.toName,
        toMask: m.toMask,
        text: m.text,
        status: this.state(m, a),
        manual: m.manual,
        error: a?.status === 'FAILED' ? a.error : null,
        reason: a?.status === 'REJECTED' ? a.reason : null,
        sentAt: m.sentAt?.toISOString() ?? null,
        byName: m.by ? (uName.get(m.by) ?? null) : null,
        createdAt: m.createdAt.toISOString(),
      };
    });
  }

  async draft(u: AuthUser, kind: MsgKind, ref: string) {
    this.need(u, kind);
    const t = await this.target(kind, ref);
    return {
      kind,
      ref,
      toName: t.toName,
      toMask: t.phone ? maskPhone(t.phone) : null,
      text: t.text,
      ready: solapiReady(),
      recent: await this.rows({ kind, refId: ref }),
    };
  }

  async send(u: AuthUser, d: SendMessageDto) {
    const kind = d.kind as MsgKind;
    this.need(u, kind);
    const t = await this.target(kind, d.ref);
    const text = d.text.trim();
    if (!text) throw new BadRequestException('보낼 내용을 적어 주세요.');
    if (msgBytes(text) > MSG_MAX_BYTES)
      throw new BadRequestException('문자가 너무 길어요 (2,000바이트까지).');
    const phone = d.to ? normalizePhone(d.to) : t.phone;
    if (phone && !/^0\d{8,10}$/.test(phone))
      throw new BadRequestException('받는 번호를 다시 확인해 주세요.');
    if (!d.manual) {
      if (!phone)
        throw new BadRequestException(
          '받는 번호가 없어요. 번호를 적어 주세요.',
        );
      if (!solapiReady())
        throw new BadRequestException(
          "솔라피 키가 서버에 아직 없어요. 직접 보내고 '직접 보냈어요'로 기록해 주세요.",
        );
      const busy = await this.rows({ kind, refId: d.ref });
      if (busy.some((m) => m.status === 'PENDING' || m.status === 'APPROVED'))
        throw new BadRequestException('승인을 기다리는 같은 문자가 있어요.');
    }
    const toName = d.toName?.trim() || t.toName;
    const m = await this.prisma.message.create({
      data: {
        kind,
        refId: d.ref,
        projectId: t.projectId,
        toName,
        toEnc: phone ? encryptField(phone) : null,
        toMask: phone ? maskPhone(phone)! : '번호 없음',
        text,
        by: u.id,
        ...(d.manual && { status: 'SENT', manual: true, sentAt: new Date() }),
      },
    });
    if (!d.manual) {
      const a = await this.approvals.request({
        kind: 'message.send',
        title: `${MSG_KINDS[kind].label} 문자: ${toName} (${m.toMask})`,
        payload: { messageId: m.id, kind, to: m.toMask, toName, text },
        refType: 'Message',
        refId: m.id,
        requestedBy: u.id,
      });
      await this.prisma.message.update({
        where: { id: m.id },
        data: { approvalId: a.id },
      });
    }
    if (d.manual && kind === 'estimate.link')
      await this.estimates.markSent(d.ref, u.id);
    if (d.manual && kind === 'care.notice')
      await this.care.markSentDone(d.ref, u.id);
    await this.audit.log({
      actor: u,
      action: d.manual ? 'message.manual' : 'message.request',
      target: 'Message',
      targetId: m.id,
      diff: { kind, ref: d.ref, to: m.toMask },
    });
    return this.draft(u, kind, d.ref).catch(() => ({ ok: true }));
  }

  /** 승인 대기를 거둔다 (요청한 사람 또는 같은 메뉴 WRITE) */
  async withdraw(u: AuthUser, id: string) {
    const m = await this.prisma.message.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('문자를 찾지 못했어요.');
    this.need(u, m.kind as MsgKind);
    if (!m.approvalId || m.status === 'SENT')
      throw new BadRequestException('거둘 요청이 없어요.');
    const res = await this.prisma.approval.updateMany({
      where: { id: m.approvalId, status: 'PENDING' },
      data: {
        status: 'REJECTED',
        reason: '요청한 사람이 거둠',
        decidedBy: u.id,
        decidedAt: new Date(),
      },
    });
    if (!res.count)
      throw new BadRequestException('이미 승인됐거나 처리됐어요.');
    await this.audit.log({
      actor: u,
      action: 'message.withdraw',
      target: 'Message',
      targetId: id,
    });
    return { ok: true };
  }

  /** 승인함 실행기: 솔라피로 보낸다. 실패하면 승인 항목이 FAILED 로 남고 다시 보내지 않는다 */
  private async deliver(a: Approval) {
    const id = a.refType === 'Message' ? a.refId : null;
    const m = id
      ? await this.prisma.message.findUnique({ where: { id } })
      : null;
    if (!m) throw new Error('문자가 지워졌어요.');
    if (m.approvalId !== a.id) throw new Error('이 문자의 요청이 아니에요.');
    if (m.status === 'SENT') return { skipped: true };
    const to = decryptField(m.toEnc);
    if (!to) throw new Error('받는 번호가 없어요.');
    if (!solapiReady()) throw new Error('솔라피 키가 서버에 없어요.');
    const r = await sendSms(
      to,
      m.text,
      msgBytes(m.text) > 90 ? MSG_KINDS[m.kind as MsgKind]?.label : undefined,
    );
    await this.prisma.message.update({
      where: { id: m.id },
      data: { status: 'SENT', sentAt: new Date(), providerId: r.id },
    });
    if (m.kind === 'estimate.link')
      await this.estimates.markSent(m.refId, m.by).catch(() => undefined);
    if (m.kind === 'care.notice')
      await this.care.markSentDone(m.refId, m.by).catch(() => undefined);
    return { to: m.toMask, providerId: r.id };
  }

  /** 공정 일정표 '업체에 2주 공정 보내기': 2주 안에 공정이 있는 업체 */
  async vendorsUpcoming(u: AuthUser) {
    this.need(u, 'vendor.schedule');
    const today = kstToday();
    const tasks = await this.prisma.scheduleTask.findMany({
      where: {
        vendorId: { not: null },
        done: false,
        endDate: { gte: today },
        startDate: { lte: new Date(today.getTime() + 13 * DAY) },
        project: { status: { in: ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] } },
      },
      select: {
        vendorId: true,
        startDate: true,
        vendorRef: { select: { name: true, trade: true, phoneEnc: true } },
      },
      orderBy: { startDate: 'asc' },
    });
    const by = new Map<
      string,
      {
        vendorId: string;
        name: string;
        trade: string;
        hasPhone: boolean;
        tasks: number;
        first: string;
      }
    >();
    for (const t of tasks) {
      if (!t.vendorId || !t.vendorRef) continue;
      const cur = by.get(t.vendorId);
      if (cur) cur.tasks += 1;
      else
        by.set(t.vendorId, {
          vendorId: t.vendorId,
          name: t.vendorRef.name,
          trade: t.vendorRef.trade,
          hasPhone: !!t.vendorRef.phoneEnc,
          tasks: 1,
          first: t.startDate.toISOString().slice(0, 10),
        });
    }
    const list = [...by.values()];
    const last = await this.prisma.message.groupBy({
      by: ['refId'],
      where: {
        kind: 'vendor.schedule',
        refId: { in: list.map((x) => x.vendorId) },
        status: 'SENT',
      },
      _max: { sentAt: true },
    });
    const lastBy = new Map(
      last.map((x) => [x.refId, x._max.sentAt?.toISOString() ?? null]),
    );
    return {
      ready: solapiReady(),
      vendors: list.map((x) => ({
        ...x,
        lastSentAt: lastBy.get(x.vendorId) ?? null,
      })),
    };
  }
}
