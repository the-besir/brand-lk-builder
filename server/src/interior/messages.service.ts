import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import type { Approval, Message, Prisma } from '@prisma/client';
import {
  MSG_KINDS,
  MSG_KIND_KEYS,
  MSG_MAX_BYTES,
  MSG_MONTH_LIMIT,
  companyAccountLine,
  msgBytes,
  type CareKind,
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
import {
  DIRECT_KINDS,
  MessagingService,
  type Plan,
} from '../messaging/messaging.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeamAccess } from '../work/team/team-access';
import { BillingService } from './billing.service';
import { CompanyService } from './company.service';
import { PunchService, punchLine } from './punch.service';
import type { SendMessageDto } from './messages.dto';

const RANK = { NONE: 0, READ: 1, WRITE: 2 } as const;
const DAY = 86_400_000;
const KST = 9 * 3_600_000;
const kstToday = () =>
  new Date(new Date(Date.now() + KST).toISOString().slice(0, 10));
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', ...o }).format(d);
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
/** 12월 23일 (화) */
const mdLong = (d: Date) =>
  fmt(d, { month: 'long', day: 'numeric', weekday: 'short' });
const hm = (d: Date) => fmt(d, { hour: 'numeric', minute: '2-digit' });
/** 2027년 1월 5일 (DB date 칸) */
const ymdKo = (d: Date) =>
  `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
const won = (n: number) => n.toLocaleString('ko-KR');

/**
 * 안내 종류마다 쓰는 알림톡 템플릿 이름 (솔라피에 등록한 이름 그대로).
 * 카카오 검수를 통과한 것만 알림톡으로, 나머지는 문자로 간다. 사후 관리는 care 종류마다 다르다.
 */
export const MSG_TEMPLATE: Partial<Record<MsgKind, string>> = {
  'estimate.link': '견적서 링크',
  'lead.received': '문의 접수 안내',
  'lead.decline': '문의 거절 안내',
  'as.received': 'A/S 접수 안내',
  'as.done': 'A/S 완료 안내',
  'office.meeting': '고객 미팅 안내',
  'pay.notice': '입금 안내',
  'share.link': '고객 페이지 링크',
  'week.report': '주간 공사 보고',
  'survey.link': '만족도 조사',
  'as.visit': 'A/S 방문 안내',
  'vendor.schedule': '협력업체 2주 공정 안내',
  'punch.vendor': '협력업체 손볼 곳 안내',
  'cust.task': '공정 시작 안내',
  'cust.inspect': '품질 점검 안내',
  'cust.punch': '손볼 곳 처리 안내',
  'cust.completion': '준공 확인 요청',
};
export const CARE_TEMPLATE: Record<CareKind, string> = {
  'call.1m': '사후 관리 한 달 안부',
  'visit.1y': '사후 관리 1년 점검',
  'end.2y': '사후 관리 설비 보증 만료',
};

/** 사무실 > 알림톡 · 문자 '안내 종류' 에 보일 것 (보내는 화면이 있는 것만) */
const KIND_INFO: Partial<
  Record<MsgKind, { where: string; to: string; auto?: boolean }>
> = {
  'pay.notice': { where: '프로젝트 > 돈 > 수금 회차', to: '손님' },
  'share.link': { where: '프로젝트 > 고객 페이지', to: '손님' },
  'survey.link': { where: 'A/S > 만족도', to: '손님' },
  'care.notice': { where: 'A/S > 사후 관리', to: '손님' },
  'as.received': { where: 'A/S 접수', to: '손님' },
  'as.visit': { where: 'A/S 방문 일정', to: '손님' },
  'as.done': { where: 'A/S 처리 완료', to: '손님' },
  'lead.received': { where: '문의', to: '손님' },
  'lead.decline': { where: '문의', to: '손님' },
  'office.meeting': { where: '사무실 > 일정 (고객 미팅)', to: '손님' },
  'vendor.schedule': { where: '일정 > 업체에 2주 공정 보내기', to: '협력업체' },
  'estimate.link': { where: '견적 > 손님 견적 링크', to: '손님' },
  'week.report': { where: '프로젝트 > 주간 보고', to: '손님' },
  'cust.task': { where: '프로젝트 > 공정표 (시작 전 공정)', to: '손님' },
  'cust.inspect': { where: '프로젝트 > 품질 점검 (끝난 점검표)', to: '손님' },
  'cust.punch': {
    where: '프로젝트 > 손볼 곳 (손님이 남긴 것 처리 뒤)',
    to: '손님',
  },
  'cust.completion': { where: '프로젝트 > 준공 확인 (확인 대기)', to: '손님' },
};
const KINDS_KEY = 'msg.kinds';

/** 받는 사람 + 문자 초안 + 알림톡 변수. phone 은 서버 안에서만 쓴다 */
interface Target {
  projectId: string | null;
  toName: string;
  phone: string | null;
  text: string;
  tpl?: string;
  vars?: Record<string, string | null | undefined>;
}

/**
 * 문자 · 알림톡 (솔라피). 회차 · 현장 · 업체 · A/S 에서 초안을 만들고
 * - 솔라피 키가 서버에 있으면 바로 보낸다 (승인함은 2026-12-30 뺐다. 기록은 승인 항목 message.send 로 보낸 사람이 승인한 것으로 남긴다)
 *   (카카오 검수를 통과한 템플릿이 있으면 알림톡 · 문구는 템플릿 그대로, 없으면 고친 문구로 문자)
 * - 없거나 직접 보냈으면 '직접 보냈어요'로 기록만 한다
 * 실행기는 승인 항목의 refId 로 기록을 찾고, 그 기록의 요청이 맞는지 본다. 받는 번호는 화면에 가린 것만.
 */
@Injectable()
export class MessagesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
    private readonly company: CompanyService,
    private readonly punch: PunchService,
    private readonly messaging: MessagingService,
    private readonly team: TeamAccess,
  ) {}

  onModuleInit() {
    this.approvals.registerHandler('message.send', (a) => this.deliver(a));
  }

  private need(u: AuthUser, kind: MsgKind) {
    const menu = MSG_KINDS[kind].menu;
    if (RANK[u.access[menu] ?? 'NONE'] < RANK.WRITE)
      throw new ForbiddenException('이 안내를 보낼 권한이 없어요.');
  }

  private portal() {
    return process.env.PORTAL_URL?.replace(/\/$/, '') || null;
  }

  /** 고객 페이지 토큰 · 주소 (켜져 있을 때만) */
  private async share(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { shareOn: true, shareTokenEnc: true },
    });
    const tok = p?.shareOn ? decryptField(p.shareTokenEnc) : null;
    const base = this.portal();
    return { tok, url: base && tok ? `${base}/p/${tok}` : null };
  }

  private noLink(what: string): never {
    throw new BadRequestException(
      this.portal()
        ? `${what} 링크가 꺼져 있어요. 먼저 켜 주세요.`
        : '서버에 PORTAL_URL 이 없어 링크를 만들 수 없어요.',
    );
  }

  /** 이름이 '손님' · '고객님'처럼 끝나면 '님'이 겹치지 않게 */
  private async target(kind: MsgKind, ref: string): Promise<Target> {
    const t = await this.buildTarget(kind, ref);
    // 알림톡 템플릿은 '#{고객명}님', '#{견적명} 견적서' 로 쓰여 있어 값 쪽에서 겹치는 말을 뺀다
    const v = t.vars ? { ...t.vars } : undefined;
    if (v?.고객명) v.고객명 = v.고객명.trim().replace(/(.)님$/, '$1');
    if (v?.견적명)
      v.견적명 = v.견적명.trim().replace(/\s*견적서?$/, '') || v.견적명;
    return { ...t, text: t.text.replace(/님님/g, '님'), vars: v };
  }

  private async buildTarget(kind: MsgKind, ref: string): Promise<Target> {
    const co = await this.company.get();
    const head = `[${co.name}]`;
    const base = { 회사명: co.name };
    if (kind.startsWith('cust.')) return this.customerTarget(kind, ref, head);
    if (kind === 'pay.notice') {
      const m = await this.prisma.paymentMilestone.findUnique({
        where: { id: ref },
        select: {
          id: true,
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
      const { tok, url } = await this.share(m.projectId);
      const acc = companyAccountLine(co);
      const due = row.dueDate ? `${mdLong(new Date(row.dueDate))}` : '';
      const lines = [
        `${head} ${name}님, 안녕하세요.`,
        `${m.project.name} ${row.label} 안내드립니다.`,
        '',
        `금액: ${won(left)}원 (VAT 포함)`,
        due ? `기한: ${due}까지` : '',
        acc ? `입금 계좌: ${acc}` : '',
        url ? `\n결제 일정은 고객 페이지에서도 보실 수 있어요.\n${url}` : '',
      ];
      return {
        projectId: m.projectId,
        toName: name,
        phone: decryptField(m.project.lead?.phoneEnc),
        text: lines.filter((l, i) => l || i === 2).join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: {
          ...base,
          고객명: name,
          현장명: m.project.name,
          회차: row.label,
          금액: won(left),
          기한: due,
          계좌: acc,
          토큰: tok,
        },
      };
    }
    if (kind === 'estimate.link') {
      const e = await this.prisma.estimate.findUnique({
        where: { id: ref },
        select: {
          title: true,
          date: true,
          linkOn: true,
          linkTokenEnc: true,
          lead: { select: { name: true, phoneEnc: true } },
        },
      });
      if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
      const tok = e.linkOn ? decryptField(e.linkTokenEnc) : null;
      const b = this.portal();
      if (!tok || !b) this.noLink('견적');
      const url = `${b}/e/${tok}`;
      const valid = mdLong(new Date(e.date.getTime() + co.validDays * DAY));
      return {
        projectId: null,
        toName: e.lead.name,
        phone: decryptField(e.lead.phoneEnc),
        text: [
          `${head} ${e.lead.name}님, 안녕하세요.`,
          `요청하신 ${e.title.replace(/\s*견적서?$/, '')} 견적서를 보내드립니다.`,
          url,
          `견적 유효 기간: ${valid}까지`,
          '궁금한 점은 이 번호로 편하게 연락 주세요.',
        ].join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: {
          ...base,
          고객명: e.lead.name,
          견적명: e.title,
          유효기간: valid,
          토큰: tok,
        },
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
      const { tok, url } = await this.share(ref);
      if (!url) this.noLink('고객 페이지');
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
        tpl: MSG_TEMPLATE[kind],
        vars: { ...base, 고객명: name, 현장명: p.name, 토큰: tok },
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
      const { tok, url } = await this.share(sv.projectId);
      if (!url) this.noLink('고객 페이지');
      const name = sv.project.lead?.name ?? '고객';
      return {
        projectId: sv.projectId,
        toName: name,
        phone: decryptField(sv.project.lead?.phoneEnc),
        text: [
          `${head} ${name}님, 안녕하세요.`,
          `${sv.project.name} 공사를 맡겨 주셔서 감사합니다.`,
          '짧은 설문으로 의견을 남겨 주시면 더 나은 시공에 반영하겠습니다.',
          `${url}#survey`,
        ].join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: { ...base, 고객명: name, 현장명: sv.project.name, 토큰: tok },
      };
    }
    if (kind === 'week.report') {
      const r = await this.prisma.weekReport.findUnique({
        where: { id: ref },
        select: {
          status: true,
          text: true,
          data: true,
          projectId: true,
          project: {
            select: {
              name: true,
              lead: { select: { name: true, phoneEnc: true } },
            },
          },
        },
      });
      if (!r) throw new NotFoundException('주간 보고를 찾지 못했어요.');
      if (r.status !== 'PUBLISHED')
        throw new BadRequestException(
          '주간 보고를 먼저 고객 페이지에 올려 주세요.',
        );
      const { tok, url } = await this.share(r.projectId);
      if (!url) this.noLink('고객 페이지');
      const d = r.data as { from?: string; to?: string; progress?: number };
      const md2 = (v?: string) =>
        v ? `${Number(v.slice(5, 7))}/${Number(v.slice(8, 10))}` : '';
      const name = r.project.lead?.name ?? '고객';
      return {
        projectId: r.projectId,
        toName: name,
        phone: decryptField(r.project.lead?.phoneEnc),
        text: `${r.text}\n\n주간 보고 · 사진 보기\n${url}`,
        tpl: MSG_TEMPLATE[kind],
        vars: {
          ...base,
          고객명: name,
          현장명: r.project.name,
          기간: d.from && d.to ? `${md2(d.from)}~${md2(d.to)}` : '',
          공정률: d.progress != null ? String(Math.round(d.progress)) : '',
          토큰: tok,
        },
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
      // 협력팀 일정 링크를 켜 둔 업체면 링크도 같이 (landing /v/:token)
      const ex = await this.prisma.vendorExtra.findUnique({
        where: { vendorId: ref },
        select: { linkOn: true, linkTokenEnc: true },
      });
      const portal = process.env.PORTAL_URL?.replace(/\/$/, '');
      const token = ex?.linkOn ? decryptField(ex.linkTokenEnc) : null;
      const link = portal && token ? `${portal}/v/${token}` : null;
      const lines = tasks.map((t) => {
        const s = md(t.startDate);
        const e = md(t.endDate);
        // 같은 주소에 현장이 둘이어도 구분되게 현장 이름을 먼저, 주소는 괄호로
        const where = t.project.address
          ? `${t.project.name} (${t.project.address})`
          : t.project.name;
        return `· ${s === e ? s : `${s}~${e}`} ${where} ${t.name}`;
      });
      return {
        projectId: null,
        toName: v.contactName || v.name,
        phone: decryptField(v.phoneEnc),
        text: [
          `${head} ${v.name}님, 앞으로 2주 공정 안내드립니다.`,
          '',
          ...lines,
          '',
          ...(link ? [`전체 일정: ${link}`, ''] : []),
          '일정이 어려우시면 미리 연락 부탁드립니다.',
        ].join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: {
          ...base,
          업체명: v.name,
          공정목록: lines.join('\n'),
          ...(link ? { 링크: link } : {}),
        },
      };
    }
    if (kind === 'punch.vendor') {
      const x = await this.punch.vendorItems(ref);
      const where = x.project.address || x.project.name;
      const items = x.items.map(
        (i) =>
          `${punchLine(i)}${i.dueDate ? ` (${Number(i.dueDate.slice(5, 7))}.${Number(i.dueDate.slice(8, 10))}까지)` : ''}`,
      );
      return {
        projectId: x.projectId,
        toName: x.vendor.contactName || x.vendor.name,
        phone: decryptField(x.vendor.phoneEnc),
        text: [
          `${head} ${x.vendor.name}님, 손볼 곳 안내드립니다.`,
          `현장: ${where}`,
          '',
          ...items,
          '',
          '처리하시면 사진과 함께 알려 주세요.',
        ].join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: {
          ...base,
          업체명: x.vendor.name,
          현장: where,
          목록: items.join('\n'),
        },
      };
    }
    if (kind === 'care.notice') {
      const c = await this.prisma.careTask.findUnique({
        where: { id: ref },
        select: {
          kind: true,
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
      const { tok, url } = await this.share(c.projectId);
      // 한 달 안내는 할 일에 만료일이 없어 같은 현장의 1년 점검 만료일(일반 공종 보증)을 쓴다
      let untilDate = c.until;
      if (!untilDate && c.kind === 'call.1m') {
        const y1 = await this.prisma.careTask.findFirst({
          where: { projectId: c.projectId, kind: 'visit.1y' },
          select: { until: true },
        });
        untilDate = y1?.until ?? null;
      }
      const until = untilDate ? ymdKo(untilDate) : '';
      const asLine = url
        ? `불편한 곳은 고객 페이지 'A/S 접수'에 사진과 함께 남겨 주시거나 이 번호로 연락 주세요.\n${url}`
        : '불편한 곳은 이 번호로 편하게 연락 주세요.';
      if (c.kind === 'call.1m') {
        // 카카오 정보성 기준: 안부가 아니라 계약에 따른 하자 보증 안내
        const text = [
          `${head} ${name}님, ${c.project.name} 공사 하자 보증 안내입니다.`,
          '공사를 마친 지 30일이 지났습니다. 계약에 따라 하자 보증 기간 동안 무상으로 처리해 드립니다.',
          ...(until ? [`- 일반 공종 보증: ${until}까지`] : []),
          url
            ? `사용하시며 불편한 곳이 있으면 고객 페이지 'A/S 접수'에 사진과 함께 남겨 주세요.\n${url}`
            : '사용하시며 불편한 곳이 있으면 이 번호로 연락 주세요.',
        ].join('\n');
        return {
          projectId: c.projectId,
          toName: name,
          phone: decryptField(c.project.lead?.phoneEnc),
          text,
          tpl: CARE_TEMPLATE['call.1m'],
          vars: {
            ...base,
            고객명: name,
            현장명: c.project.name,
            보증만료일: until,
            토큰: tok,
          },
        };
      }
      const body =
        c.kind === 'visit.1y'
          ? [
              `공사를 마친 지 곧 1년입니다. 일반 공종 하자 보증이 ${until}까지입니다.`,
              '보증이 끝나기 전에 무료 점검 방문을 해 드리려 합니다. 편한 날짜를 알려 주세요.',
            ]
          : [
              `설비 · 욕실(방수) 하자 보증이 ${until}까지입니다.`,
              '누수, 배수, 실리콘 등 점검이 필요하시면 보증 기간 안에 알려 주세요.',
            ];
      return {
        projectId: c.projectId,
        toName: name,
        phone: decryptField(c.project.lead?.phoneEnc),
        text: [`${head} ${name}님, 안녕하세요.`, ...body, asLine].join('\n'),
        tpl: CARE_TEMPLATE[c.kind as CareKind],
        vars: {
          ...base,
          고객명: name,
          현장명: c.project.name,
          보증만료일: until,
          토큰: tok,
        },
      };
    }
    if (kind === 'office.meeting') {
      const ev = await this.prisma.officeEvent.findUnique({
        where: { id: ref },
        select: { date: true, time: true, place: true, projectId: true },
      });
      if (!ev) throw new NotFoundException('일정을 찾지 못했어요.');
      if (!ev.projectId || !ev.time)
        throw new BadRequestException(
          '현장과 시간이 있는 일정만 고객에게 안내할 수 있어요.',
        );
      const p = await this.prisma.project.findUnique({
        where: { id: ev.projectId },
        select: {
          name: true,
          address: true,
          lead: { select: { name: true, phoneEnc: true } },
        },
      });
      if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
      const name = p.lead?.name ?? '고객';
      const when = `${mdLong(ev.date)} ${ev.time}`;
      const place = ev.place?.trim() || p.address || p.name;
      return {
        projectId: ev.projectId,
        toName: name,
        phone: decryptField(p.lead?.phoneEnc),
        text: [
          `${head} ${name}님, 안녕하세요.`,
          `${p.name} 미팅 일정 안내드립니다.`,
          `일시: ${when}`,
          `장소: ${place}`,
          '일정이 어려우시면 이 번호로 연락 주세요.',
        ].join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: {
          ...base,
          고객명: name,
          현장명: p.name,
          일시: when,
          장소: place,
        },
      };
    }
    if (kind === 'lead.received' || kind === 'lead.decline') {
      const l = await this.prisma.lead.findUnique({
        where: { id: ref },
        select: { name: true, phoneEnc: true },
      });
      if (!l) throw new NotFoundException('문의를 찾지 못했어요.');
      return {
        projectId: null,
        toName: l.name,
        phone: decryptField(l.phoneEnc),
        text: [
          `${head} ${l.name}님, 안녕하세요.`,
          ...(kind === 'lead.received'
            ? [
                '인테리어 견적 문의 잘 받았습니다.',
                '담당자가 내용을 확인한 뒤 곧 연락드리겠습니다.',
              ]
            : [
                '견적 문의 주셔서 감사합니다.',
                '아쉽게도 이번 공사는 일정상 맡아 드리기 어렵습니다. 다음에 다시 찾아 주시면 성심껏 도와드리겠습니다.',
              ]),
        ].join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: { ...base, 고객명: l.name },
      };
    }
    // as.received · as.visit · as.done (그 밖의 종류는 아래에서 막는다)
    if (!kind.startsWith('as.'))
      throw new BadRequestException('아직 보낼 수 없는 안내예요.');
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
    const own = !!t.reporterPhoneEnc;
    const name =
      (own ? t.reporterName : null) ?? t.project.lead?.name ?? '고객';
    const phone = decryptField(
      own ? t.reporterPhoneEnc : t.project.lead?.phoneEnc,
    );
    const hello = `${head} ${name}님, 안녕하세요.`;
    if (kind === 'as.received')
      return {
        projectId: t.projectId,
        toName: name,
        phone,
        text: [
          hello,
          `접수하신 A/S(${t.title}) 잘 받았습니다.`,
          '담당자가 확인한 뒤 방문 일정을 안내드리겠습니다.',
        ].join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: { ...base, 고객명: name, 제목: t.title },
      };
    if (kind === 'as.done')
      return {
        projectId: t.projectId,
        toName: name,
        phone,
        text: [
          hello,
          `접수하신 A/S(${t.title}) 처리를 마쳤습니다.`,
          '불편한 점이 남아 있으면 이 번호로 연락 주세요.',
        ].join('\n'),
        tpl: MSG_TEMPLATE[kind],
        vars: { ...base, 고객명: name, 제목: t.title },
      };
    if (kind !== 'as.visit')
      throw new BadRequestException('아직 보낼 수 없는 안내예요.');
    if (!t.visitAt || t.status === 'DONE' || t.status === 'CANCELED')
      throw new BadRequestException(
        '방문 일시가 잡힌 A/S 만 안내할 수 있어요.',
      );
    const when = `${mdLong(t.visitAt)} ${hm(t.visitAt)}`;
    return {
      projectId: t.projectId,
      toName: name,
      phone,
      text: [
        hello,
        `접수하신 A/S(${t.title}) 방문 일정 안내드립니다.`,
        `방문: ${when}`,
        '시간 변경이 필요하시면 이 번호로 연락 주세요.',
      ].join('\n'),
      tpl: MSG_TEMPLATE[kind],
      vars: { ...base, 고객명: name, 제목: t.title, 방문일시: when },
    };
  }

  /** 손님 안내 (공정 시작 · 품질 점검 · 손볼 곳 처리 · 준공 확인 요청) */
  private async customerTarget(
    kind: MsgKind,
    ref: string,
    head: string,
  ): Promise<Target> {
    const co = await this.company.get();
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
    let vars: Record<string, string> = {};
    if (kind === 'cust.task') {
      const t = await this.prisma.scheduleTask.findUnique({
        where: { id: ref },
        select: { projectId: true, startDate: true, project: proj },
      });
      if (!t) throw new NotFoundException('공정을 찾지 못했어요.');
      p = t.project;
      // 같은 날 시작하는 공정은 한 안내에
      const same = await this.prisma.scheduleTask.findMany({
        where: { projectId: t.projectId, startDate: t.startDate, done: false },
        orderBy: { sort: 'asc' },
        select: { name: true },
      });
      const names = [...new Set(same.map((x) => x.name))].join(' · ');
      body = [
        `${mdLong(t.startDate)}부터 ${names} 공사를 시작합니다.`,
        '작업 중 소음이나 자재 반입이 있을 수 있습니다. 불편하신 점은 이 번호로 연락 주세요.',
      ];
      link = '전체 공정은 고객 페이지에서 보실 수 있어요.';
      vars = { 시작일: mdLong(t.startDate), 공종: names };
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
      const ok = items.filter((i) => i.result === 'ok').length;
      body = [
        `${ins.title} 공사 품질 점검을 마쳤습니다.`,
        `확인 항목 ${items.length}개 중 이상 없음 ${ok}개입니다.`,
        '고칠 부분은 손볼 곳으로 처리해 드립니다.',
      ];
      link = '점검 항목과 사진은 고객 페이지에서 보실 수 있어요.';
      vars = {
        공종: ins.title,
        전체: String(items.length),
        정상: String(ok),
      };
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
      const short = what.length > 40 ? `${what.slice(0, 40)}…` : what;
      body = [`남겨 주신 손볼 곳 #${it.no} 처리를 마쳤습니다.`, `(${short})`];
      link = '처리 사진은 고객 페이지에서 보실 수 있어요.';
      vars = { 번호: `#${it.no}`, 내용: short };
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
        `${p.name} 공사를 마쳤습니다. 그동안 감사했습니다.`,
        "고객 페이지 '준공 확인'에서 정산과 하자 보증 내용을 보시고 확인(서명) 부탁드립니다.",
      ];
    } else throw new BadRequestException('모르는 안내예요.');
    const { tok, url } = await this.share(p.id);
    if (kind === 'cust.completion' && !url) this.noLink('고객 페이지');
    const name = p.lead?.name ?? '고객';
    return {
      projectId: p.id,
      toName: name,
      phone: decryptField(p.lead?.phoneEnc),
      text: [
        `${head} ${name}님, 안녕하세요.`,
        ...body,
        ...(url ? [link ? `${link}\n${url}` : url] : []),
      ].join('\n'),
      tpl: MSG_TEMPLATE[kind],
      vars: {
        회사명: co.name,
        고객명: name,
        현장명: p.name,
        토큰: tok,
        ...vars,
      },
    };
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
    // 화면에서 바로 보내다 실패한 것 (팀원 초대 · 협력팀 일정 링크)
    if (m.status === 'FAILED') return 'FAILED';
    if (!a) return 'REJECTED';
    if (a.status === 'PENDING') return 'PENDING';
    if (a.status === 'APPROVED') return 'APPROVED';
    if (a.status === 'EXECUTED') return 'SENT';
    if (a.status === 'FAILED') return 'FAILED';
    return 'REJECTED';
  }

  private async view(ms: Message[]) {
    const ids = ms.flatMap((m) => (m.approvalId ? [m.approvalId] : []));
    const [as, users] = await Promise.all([
      this.prisma.approval.findMany({ where: { id: { in: ids } } }),
      this.prisma.user.findMany({
        where: { id: { in: ms.flatMap((m) => (m.by ? [m.by] : [])) } },
        select: { id: true, name: true },
      }),
    ]);
    const byId = new Map(as.map((a) => [a.id, a]));
    const uName = new Map(users.map((x) => [x.id, x.name]));
    return ms.map((m) => {
      const a = m.approvalId ? byId.get(m.approvalId) : null;
      return {
        id: m.id,
        kind: m.kind,
        projectId: m.projectId,
        channel: m.channel as 'sms' | 'alimtalk',
        toName: m.toName,
        toMask: m.toMask,
        text: m.text,
        status: this.state(m, a),
        manual: m.manual,
        error:
          a?.status === 'FAILED'
            ? a.error
            : m.status === 'FAILED'
              ? ((m.vars as { error?: string } | null)?.error ?? null)
              : null,
        reason: a?.status === 'REJECTED' ? a.reason : null,
        sentAt: m.sentAt?.toISOString() ?? null,
        byName: m.by ? (uName.get(m.by) ?? null) : null,
        createdAt: m.createdAt.toISOString(),
      };
    });
  }

  private async rows(where: { kind: string; refId: string }) {
    const ms = await this.prisma.message.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    return this.view(ms);
  }

  private plan(t: Target): Promise<Plan> {
    return this.messaging.plan(t.tpl, t.vars);
  }

  async draft(u: AuthUser, kind: MsgKind, ref: string) {
    this.need(u, kind);
    const t = await this.target(kind, ref);
    const p = await this.plan(t);
    const off = await this.offKinds();
    return {
      kind,
      ref,
      toName: t.toName,
      toMask: t.phone ? maskPhone(t.phone) : null,
      channel: p.channel,
      /** 알림톡 버튼 수 (버튼이 있을 때만 '버튼을 누르면 링크가 열려요'를 보여 준다) */
      buttons: p.channel === 'alimtalk' ? (p.tpl.buttons ?? 0) : 0,
      /** 알림톡이 아닌 까닭 (문자일 때) */
      why: p.channel === 'sms' ? p.why : null,
      /** 알림톡은 카카오가 검수한 문구 그대로 나가 고칠 수 없다. 직접 보낼 때 쓰라고 문자 문구도 준다 */
      text: p.channel === 'alimtalk' ? p.text : t.text,
      smsText: t.text,
      ready: this.messaging.ready(),
      off: off.includes(kind),
      recent: await this.rows({ kind, refId: ref }),
    };
  }

  async send(u: AuthUser, d: SendMessageDto) {
    const kind = d.kind as MsgKind;
    this.need(u, kind);
    const t = await this.target(kind, d.ref);
    const plan = d.manual ? null : await this.plan(t);
    const ata = plan?.channel === 'alimtalk' ? plan : null;
    const text = ata ? ata.text : d.text.trim();
    if (!text) throw new BadRequestException('보낼 내용을 적어 주세요.');
    if (!ata && msgBytes(text) > MSG_MAX_BYTES)
      throw new BadRequestException('문자가 너무 길어요 (2,000바이트까지).');
    const phone = d.to ? normalizePhone(d.to) : t.phone;
    if (phone && !/^0\d{8,10}$/.test(phone))
      throw new BadRequestException('받는 번호를 다시 확인해 주세요.');
    if (!d.manual) {
      if (!phone)
        throw new BadRequestException(
          '받는 번호가 없어요. 번호를 적어 주세요.',
        );
      if (!this.messaging.ready())
        throw new BadRequestException(
          "솔라피 키가 서버에 아직 없어요. 직접 보내고 '직접 보냈어요'로 기록해 주세요.",
        );
      if ((await this.offKinds()).includes(kind))
        throw new BadRequestException(
          "이 안내는 꺼져 있어요. 사무실 > 알림톡 · 문자 '안내 종류'에서 켜 주세요.",
        );
      const busy = await this.rows({ kind, refId: d.ref });
      if (busy.some((m) => m.status === 'PENDING' || m.status === 'APPROVED'))
        throw new BadRequestException(
          '예전에 승인함에 올린 같은 안내가 있어요. 아래 기록에서 거두고 다시 보내 주세요.',
        );
    }
    const toName = d.toName?.trim() || t.toName;
    const channel = ata ? 'alimtalk' : 'sms';
    const m = await this.prisma.message.create({
      data: {
        kind,
        refId: d.ref,
        projectId: t.projectId,
        channel,
        ...(ata && {
          templateId: ata.tpl.templateId,
          pfId: ata.tpl.pfId,
          vars: { names: ata.tpl.vars, values: ata.vars },
        }),
        toName,
        toEnc: phone ? encryptField(phone) : null,
        toMask: phone ? maskPhone(phone)! : '번호 없음',
        text,
        by: u.id,
        ...(d.manual && { status: 'SENT', manual: true, sentAt: new Date() }),
      },
    });
    let failed: string | null = null;
    if (!d.manual) {
      const label = `${MSG_KINDS[kind].label} ${ata ? '알림톡' : '문자'}`;
      // 실행기가 기록의 approvalId 를 맞춰 보므로 먼저 적어 둔다
      const approvalId = randomUUID();
      await this.prisma.message.update({
        where: { id: m.id },
        data: { approvalId },
      });
      const a = await this.approvals.run({
        id: approvalId,
        kind: 'message.send',
        title: `${label}: ${toName} (${m.toMask})`,
        payload: {
          messageId: m.id,
          kind,
          channel,
          to: m.toMask,
          toName,
          text,
        },
        refType: 'Message',
        refId: m.id,
        requestedBy: u.id,
      });
      if (a.status === 'FAILED') failed = a.error ?? '';
    }
    await this.audit.log({
      actor: u,
      action: d.manual ? 'message.manual' : 'message.request',
      target: 'Message',
      targetId: m.id,
      diff: { kind, channel, ref: d.ref, to: m.toMask },
    });
    if (failed !== null)
      throw new BadRequestException(`보내지 못했어요. ${failed}`.trim());
    return this.draft(u, kind, d.ref).catch(() => ({ ok: true }));
  }

  /** 승인 대기를 거둔다 (같은 메뉴 WRITE) */
  async withdraw(u: AuthUser, id: string) {
    const m = await this.prisma.message.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('보낸 기록을 찾지 못했어요.');
    if (m.kind in MSG_KINDS) this.need(u, m.kind as MsgKind);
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

  /**
   * message.send 처리기: 솔라피로 보낸다. 실패하면 승인 항목이 FAILED 로 남고 다시 보내지 않는다.
   * 알림톡은 카카오톡을 안 쓰는 번호면 솔라피가 같은 내용을 문자로 대신 보낸다.
   */
  private async deliver(a: Approval) {
    const id = a.refType === 'Message' ? a.refId : null;
    const m = id
      ? await this.prisma.message.findUnique({ where: { id } })
      : null;
    if (!m) throw new Error('보낼 기록이 지워졌어요.');
    if (m.approvalId !== a.id) throw new Error('이 기록의 요청이 아니에요.');
    if (m.status === 'SENT') return { skipped: true };
    const to = decryptField(m.toEnc);
    if (!to) throw new Error('받는 번호가 없어요.');
    if (!this.messaging.ready()) throw new Error('솔라피 키가 서버에 없어요.');
    let r: { id: string | null };
    if (m.channel === 'alimtalk' && m.templateId && m.pfId) {
      const v = m.vars as { names: string[]; values: Record<string, string> };
      r = await this.messaging.alimtalk(
        to,
        { templateId: m.templateId, pfId: m.pfId, vars: v.names },
        v.values,
      );
    } else {
      r = await this.messaging.sms(
        to,
        m.text,
        msgBytes(m.text) > 90 ? MSG_KINDS[m.kind as MsgKind]?.label : undefined,
      );
    }
    await this.prisma.message.update({
      where: { id: m.id },
      data: { status: 'SENT', sentAt: new Date(), providerId: r.id },
    });
    return { to: m.toMask, channel: m.channel, providerId: r.id };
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
      ready: this.messaging.ready(),
      vendors: list.map((x) => ({
        ...x,
        lastSentAt: lastBy.get(x.vendorId) ?? null,
      })),
    };
  }

  /* ── 사무실 > 알림톡 · 문자 ── */

  private async offKinds(): Promise<string[]> {
    const s = await this.prisma.setting.findUnique({
      where: { key: KINDS_KEY },
    });
    const v = s?.value as { off?: unknown } | null;
    return Array.isArray(v?.off)
      ? v.off.filter((x): x is string => typeof x === 'string')
      : [];
  }

  /** 달마다 보낸 기록 · 종류별 켜고 끄기 */
  async office(u: AuthUser, month: string) {
    // 한국 시간 달 첫날 0시 ~ 다음 달 첫날 0시. from 에 setUTCMonth 를 쓰면 UTC 로는 전달 말일이라 마지막 날이 빠진다
    const [y, mo] = month.split('-').map(Number);
    const next = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
    const from = new Date(`${month}-01T00:00:00+09:00`);
    const to = new Date(`${next}-01T00:00:00+09:00`);
    const [ms, off, who] = await Promise.all([
      this.prisma.message.findMany({
        where: { createdAt: { gte: from, lt: to } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.offKinds(),
      this.team.who(u),
    ]);
    const rows = await this.view(ms);
    const pids = [
      ...new Set(ms.flatMap((m) => (m.projectId ? [m.projectId] : []))),
    ];
    const ps = await this.prisma.project.findMany({
      where: { id: { in: pids } },
      select: { id: true, name: true },
    });
    const pName = new Map(ps.map((p) => [p.id, p.name]));
    const label = (k: string) =>
      MSG_KINDS[k as MsgKind]?.label ??
      DIRECT_KINDS[k as keyof typeof DIRECT_KINDS]?.label ??
      k;
    const history = rows.map((r) => ({
      ...r,
      label: `${label(r.kind)}${r.channel === 'alimtalk' ? ' · 알림톡' : r.manual ? '' : ' · 문자'}`,
      projectName: r.projectId ? (pName.get(r.projectId) ?? null) : null,
      note: r.error ?? (r.reason ? `반려: ${r.reason}` : null),
    }));
    const stat = (s: MsgStatusKey) =>
      history.filter((r) => r.status === s).length;
    return {
      month,
      ready: this.messaging.ready(),
      canEdit: who.boss,
      quota: {
        limit: MSG_MONTH_LIMIT,
        used: history.filter((r) => r.status === 'SENT' && !r.manual).length,
      },
      counts: {
        all: history.length,
        sent: stat('SENT'),
        failed: stat('FAILED'),
        waiting: stat('PENDING') + stat('APPROVED'),
      },
      history,
      kinds: MSG_KIND_KEYS.flatMap((k) => {
        const info = KIND_INFO[k];
        if (!info) return [];
        return [
          {
            kind: k,
            label: MSG_KINDS[k].label,
            ...info,
            auto: !!info.auto,
            count: history.filter((r) => r.kind === k).length,
            on: !off.includes(k),
          },
        ];
      }),
    };
  }

  async setKind(u: AuthUser, kind: string, on: boolean) {
    await this.team.boss(u);
    if (!(kind in MSG_KINDS))
      throw new BadRequestException('모르는 안내 종류예요.');
    const off = new Set(await this.offKinds());
    if (on) off.delete(kind);
    else off.add(kind);
    const value = { off: [...off] } as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key: KINDS_KEY },
      create: { key: KINDS_KEY, value },
      update: { value },
    });
    await this.audit.log({
      actor: u,
      action: 'message.kind',
      target: 'Setting',
      targetId: KINDS_KEY,
      diff: { kind, on },
    });
    return { ok: true };
  }

  /** 승인된 알림톡 템플릿 (연결 화면 · 확인용) */
  async templates() {
    if (!this.messaging.ready()) return { ready: false, templates: [] };
    const list = await this.messaging.templates(true);
    const want = new Set([
      ...Object.values(MSG_TEMPLATE),
      ...Object.values(CARE_TEMPLATE),
      ...Object.values(DIRECT_KINDS).map((x) => x.tpl),
    ]);
    return {
      ready: true,
      templates: list.map((t) => ({
        name: t.name,
        used: want.has(t.name),
        vars: t.vars,
      })),
      missing: [...want].filter((n) => !list.some((t) => t.name === n)),
    };
  }
}
