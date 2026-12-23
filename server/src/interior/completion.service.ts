import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Completion, Prisma } from '@prisma/client';
import {
  WARRANTY_NOTE,
  companyAccountLine,
  warrantyRows,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { ThrottleService } from '../auth/throttle.service';
import { decryptField } from '../common/crypto';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SurveyService } from './survey.service';
import { PunchService } from './punch.service';
import { InspectionService } from './inspection.service';
import { BillingService } from './billing.service';
import { CompanyService } from './company.service';
import { stableHash } from './contract.service';
import { CareService, projectTrades } from './care.service';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 아직 준공 전 상태 (준공 확인되면 COMPLETED 로 바꾼다) */
const BEFORE = ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] as const;
const DONE = ['SIGNED', 'RECORDED'];

/** 준공 확인서 · 하자 보증서 내용. 요청 때 이대로 굳힌다 (고객 연락처 · 원가는 넣지 않는다) */
export interface CompletionSnapshot {
  projectName: string;
  address: string;
  areaPyeong: number | null;
  customer: string;
  startDate: string | null;
  plannedEnd: string | null;
  completedOn: string;
  contractAmount: number;
  changes: number;
  paid: number;
  outstanding: number;
  unpaid: { label: string; amount: number; dueDate: string | null }[];
  punch: string[];
  warranty: { years: number; trades: string[]; until: string }[];
  warrantyNote: string;
  company: { name: string; ceo: string; phone: string; address: string };
  account: string;
}

/**
 * 준공 확인 · 하자 보증 (현장 머리 '준공' 창, 메뉴 proj).
 * 준공일 · 남은 손볼 곳을 정해 확인을 요청하면 정산 · 보증 기간까지 굳히고, 손님이 고객 페이지에서 서명하거나
 * 담당자가 받은 확인(종이 · 통화)을 기록하면 현장이 준공으로 바뀌고 A/S 보증이 그 날부터 센다.
 */
@Injectable()
export class CompletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly company: CompanyService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly throttle: ThrottleService,
    private readonly care: CareService,
    private readonly surveys: SurveyService,
    private readonly punch: PunchService,
    private readonly inspections: InspectionService,
  ) {}

  async snapshot(
    projectId: string,
    completedOn: string,
    punch: string[],
  ): Promise<CompletionSnapshot> {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        address: true,
        areaPyeong: true,
        startDate: true,
        endDate: true,
        contractAmount: true,
        lead: { select: { name: true } },
        changeOrders: { where: { status: 'APPROVED' }, select: { id: true } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const [b, co, trades] = await Promise.all([
      this.billing.detail(projectId),
      this.company.get(),
      projectTrades(this.prisma, projectId),
    ]);
    return {
      projectName: p.name,
      address: p.address,
      areaPyeong: p.areaPyeong,
      customer: p.lead?.name ?? '',
      startDate: iso(p.startDate),
      plannedEnd: iso(p.endDate),
      completedOn,
      contractAmount: p.contractAmount,
      changes: p.changeOrders.length,
      paid: b.totals.paid,
      outstanding: b.totals.outstanding,
      unpaid: b.milestones
        .filter((m) => m.amount > m.paid)
        .map((m) => ({
          label: m.label,
          amount: m.amount - m.paid,
          dueDate: iso(m.dueDate),
        })),
      punch: punch.map((x) => x.trim()).filter(Boolean),
      warranty: warrantyRows(trades, completedOn),
      warrantyNote: WARRANTY_NOTE,
      company: {
        name: co.name,
        ceo: co.ceo,
        phone: co.phone,
        address: co.address,
      },
      account: companyAccountLine(co),
    };
  }

  /** 지금 살아 있는 건 (확인 대기 · 서명 · 기록) */
  private current(projectId: string) {
    return this.prisma.completion.findFirst({
      where: {
        projectId,
        status: { in: ['REQUESTED', 'SIGNED', 'RECORDED'] },
      },
      orderBy: { requestedAt: 'desc' },
    });
  }

  private async view(c: Completion | null) {
    if (!c) return null;
    const by = c.recordedBy
      ? await this.prisma.user.findUnique({
          where: { id: c.recordedBy },
          select: { name: true },
        })
      : null;
    return {
      id: c.id,
      status: c.status as 'REQUESTED' | 'SIGNED' | 'RECORDED',
      completedOn: iso(c.completedOn)!,
      snapshot: c.snapshot as unknown as CompletionSnapshot,
      hash: c.hash,
      requestedAt: c.requestedAt.toISOString(),
      signerName: c.signerName,
      signImage: c.signImage,
      signedAt: c.signedAt?.toISOString() ?? null,
      signIp: c.signIp,
      signUa: c.signUa,
      recordNote: c.recordNote,
      recordedByName: by?.name ?? null,
    };
  }

  /** 콘솔: 지금 내용(기본 준공일 = 오늘) + 살아 있는 건 + 지난 기록 */
  async get(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { shareOn: true, status: true, completedOn: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const cur = await this.current(projectId);
    const live = await this.snapshot(
      projectId,
      cur ? iso(cur.completedOn)! : kstToday(),
      cur ? (cur.snapshot as unknown as CompletionSnapshot).punch : [],
    );
    const history = await this.prisma.completion.findMany({
      where: { projectId, status: { in: ['CANCELED', 'SUPERSEDED'] } },
      orderBy: { requestedAt: 'desc' },
      take: 10,
      select: {
        id: true,
        status: true,
        completedOn: true,
        requestedAt: true,
        closedAt: true,
      },
    });
    return {
      live,
      /** 손볼 곳 탭의 남은 항목 (확인서 '남은 손볼 곳'으로 채워 쓴다) */
      openPunch: await this.punch.openLines(projectId),
      /** 품질 점검 요약 (점검해야 하는데 안 끝낸 공정) */
      inspections: await this.inspections.summaryFor(projectId),
      current: await this.view(cur),
      shareOn: p.shareOn,
      projectStatus: p.status,
      completedOn: iso(p.completedOn),
      history: history.map((h) => ({
        ...h,
        completedOn: iso(h.completedOn),
      })),
    };
  }

  private checkDate(v: string) {
    if (v > kstToday())
      throw new BadRequestException('준공일은 오늘이나 지난 날이어야 해요.');
  }

  /** 지금 건을 닫고 새 건을 만든다 (SIGNED · RECORDED 를 다시 받을 땐 replace) */
  private async open(
    u: AuthUser,
    projectId: string,
    d: { completedOn: string; punch: string[]; replace?: boolean },
    extra: Partial<Prisma.CompletionUncheckedCreateInput>,
  ) {
    this.checkDate(d.completedOn);
    const cur = await this.current(projectId);
    if (cur && DONE.includes(cur.status) && !d.replace)
      throw new BadRequestException(
        '이미 준공 확인을 받았어요. 다시 받으려면 "다시 받기"를 눌러 주세요.',
      );
    const snap = await this.snapshot(projectId, d.completedOn, d.punch);
    const now = new Date();
    const close = cur
      ? [
          this.prisma.completion.update({
            where: { id: cur.id },
            data: {
              status: DONE.includes(cur.status) ? 'SUPERSEDED' : 'CANCELED',
              closedAt: now,
            },
          }),
        ]
      : [];
    const res = await this.prisma.$transaction([
      ...close,
      this.prisma.completion.create({
        data: {
          projectId,
          completedOn: day(d.completedOn),
          snapshot: snap as unknown as Prisma.InputJsonValue,
          hash: stableHash(snap),
          requestedBy: u.id,
          ...extra,
        },
      }),
    ]);
    const created = res[res.length - 1];
    return { cur, created };
  }

  async request(
    u: AuthUser,
    projectId: string,
    d: { completedOn: string; punch: string[]; replace?: boolean },
  ) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { shareOn: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    if (!p.shareOn)
      throw new BadRequestException(
        '손님은 고객 페이지에서 확인해요. 고객 페이지 링크를 먼저 열어 주세요.',
      );
    const { cur } = await this.open(u, projectId, d, {});
    await this.audit.log({
      actor: u,
      action: 'completion.request',
      target: 'Project',
      targetId: projectId,
      diff: { completedOn: d.completedOn, replaced: cur?.status ?? null },
    });
    return this.get(projectId);
  }

  /**
   * 담당자가 받은 준공 확인 기록 (종이 · 통화 등). 확인 대기 건이 있고 날짜 · 손볼 곳이 같으면 그 건을 기록으로 바꾸고,
   * 아니면 지금 내용으로 새 건을 만들어 바로 기록한다.
   */
  async record(
    u: AuthUser,
    projectId: string,
    d: {
      completedOn: string;
      punch: string[];
      note: string;
      replace?: boolean;
    },
  ) {
    this.checkDate(d.completedOn);
    const cur = await this.current(projectId);
    const same =
      cur?.status === 'REQUESTED' &&
      iso(cur.completedOn) === d.completedOn &&
      JSON.stringify((cur.snapshot as unknown as CompletionSnapshot).punch) ===
        JSON.stringify(d.punch.map((x) => x.trim()).filter(Boolean));
    let id: string;
    if (same && cur) {
      const r = await this.prisma.completion.updateMany({
        where: { id: cur.id, status: 'REQUESTED' },
        data: {
          status: 'RECORDED',
          recordNote: d.note.trim(),
          recordedBy: u.id,
          signedAt: new Date(),
        },
      });
      if (!r.count) throw new BadRequestException('이미 확인을 받았어요.');
      id = cur.id;
    } else {
      const { created } = await this.open(u, projectId, d, {
        status: 'RECORDED',
        recordNote: d.note.trim(),
        recordedBy: u.id,
        signedAt: new Date(),
      });
      id = created.id;
    }
    await this.finish(projectId, d.completedOn);
    await this.audit.log({
      actor: u,
      action: 'completion.record',
      target: 'Project',
      targetId: projectId,
      diff: { id, completedOn: d.completedOn, note: d.note.trim() },
    });
    return this.get(projectId);
  }

  async cancel(u: AuthUser, projectId: string) {
    const cur = await this.current(projectId);
    if (cur?.status !== 'REQUESTED')
      throw new BadRequestException('확인을 기다리는 준공 확인서가 없어요.');
    await this.prisma.completion.updateMany({
      where: { id: cur.id, status: 'REQUESTED' },
      data: { status: 'CANCELED', closedAt: new Date() },
    });
    await this.audit.log({
      actor: u,
      action: 'completion.cancel',
      target: 'Project',
      targetId: projectId,
    });
    return this.get(projectId);
  }

  /** 준공 처리: 아직 준공 전이면 COMPLETED 로, 준공일을 적는다 (A/S 보증은 이 날부터) */
  private async finish(projectId: string, completedOn: string) {
    const p = await this.prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { status: true },
    });
    await this.prisma.project.update({
      where: { id: projectId },
      data: {
        completedOn: day(completedOn),
        ...((BEFORE as readonly string[]).includes(p.status)
          ? { status: 'COMPLETED' as const }
          : {}),
      },
    });
    // 사후 관리 연락 일정을 준공일에 맞춘다
    await this.care.ensure(projectId).catch(() => undefined);
    // 만족도 조사를 열어 둔다 (문자는 담당이 사후 관리에서 보낸다)
    await this.surveys.open(null, projectId).catch(() => undefined);
  }

  /* ── 고객 페이지 ── */

  async forShare(projectId: string) {
    const c = await this.current(projectId);
    if (!c) return null;
    const lead = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { lead: { select: { phoneEnc: true } } },
    });
    return {
      status: c.status as 'REQUESTED' | 'SIGNED' | 'RECORDED',
      snapshot: c.snapshot as unknown as CompletionSnapshot,
      hash: c.hash,
      signerName: c.signerName,
      signImage: c.signImage,
      signedAt: c.signedAt?.toISOString() ?? null,
      needsPhone: !!lead?.lead?.phoneEnc,
    };
  }

  async sign(
    projectId: string,
    d: { name: string; phone4?: string; agree: boolean; signature: string },
    meta: { ip: string | null; ua: string | null },
  ) {
    const key = `completion:${projectId}`;
    await this.throttle.assertOpen(key);
    const c = await this.current(projectId);
    if (!c || c.status !== 'REQUESTED')
      throw new BadRequestException(
        c && DONE.includes(c.status)
          ? '이미 확인했어요.'
          : '확인할 준공 확인서가 없어요. 담당자에게 문의해 주세요.',
      );
    if (!d.agree)
      throw new BadRequestException('준공 내용을 확인하고 동의해 주세요.');
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(d.signature))
      throw new BadRequestException('서명을 다시 해 주세요.');
    if (d.signature.length < 1500)
      throw new BadRequestException('서명이 너무 짧아요. 다시 해 주세요.');
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        managerId: true,
        lead: { select: { phoneEnc: true } },
      },
    });
    const phone = decryptField(p?.lead?.phoneEnc);
    if (phone && phone.slice(-4) !== (d.phone4 ?? '').trim()) {
      await this.throttle.fail(key);
      throw new BadRequestException(
        '휴대폰 번호 뒤 4자리가 맞지 않아요. 계약할 때 알려 주신 번호로 확인해 주세요.',
      );
    }
    if (stableHash(c.snapshot) !== c.hash)
      throw new BadRequestException(
        '준공 확인서 내용을 확인하지 못했어요. 담당자에게 문의해 주세요.',
      );
    const r = await this.prisma.completion.updateMany({
      where: { id: c.id, status: 'REQUESTED' },
      data: {
        status: 'SIGNED',
        signerName: d.name.trim(),
        signImage: d.signature,
        signedAt: new Date(),
        signIp: meta.ip?.slice(0, 64) ?? null,
        signUa: meta.ua?.slice(0, 300) ?? null,
      },
    });
    if (!r.count) throw new BadRequestException('이미 확인했어요.');
    await this.throttle.reset(key);
    await this.finish(projectId, iso(c.completedOn)!);
    await this.audit.log({
      actor: null,
      action: 'completion.sign',
      target: 'Project',
      targetId: projectId,
      diff: { by: 'customer', name: d.name.trim(), hash: c.hash },
    });
    const n = {
      kind: 'completion.signed',
      title: `${d.name.trim()}님이 준공 확인서에 서명했어요`,
      body: `${p?.name ?? ''} · 하자 보증이 ${iso(c.completedOn)}부터 시작돼요`,
      link: `/proj/${projectId}`,
    };
    await this.notifications.notifyAdmins(n).catch(() => undefined);
    if (p?.managerId)
      await this.notifications
        .notifyUsers([p.managerId], n)
        .catch(() => undefined);
    return { ok: true };
  }
}
