import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ESTIMATE_VAT_RATE, TRADES, estimateTotals } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 견적 원가는 VAT 별도라 지출(VAT 포함)과 비교하려고 10% 를 더한다 */
const withVat = (v: number) => Math.round(v * (1 + ESTIMATE_VAT_RATE));
const DONE_STATUS = ['COMPLETED', 'AFTER_SERVICE'];
const OTHER = '기타·관리';

/** 정산 한 줄: 공종 · 변경 공사 · 인건비 · A/S 처리비. 금액은 VAT 포함 */
export interface CloseLine {
  key: string;
  label: string;
  /** 견적 · 합의 때 예상 원가 (근거가 없으면 null) */
  planned: number | null;
  actual: number;
}

/** 마감 정산 내용. 마감 때 이대로 굳힌다 (원가가 들어 있어 fin 메뉴 · 원가 권한만 본다) */
export interface CloseSnapshot {
  projectName: string;
  customer: string | null;
  manager: string | null;
  contractDate: string | null;
  completedOn: string | null;
  estimateNo: string | null;
  revenue: {
    /** 계약 견적 합계 (VAT 포함, 없으면 null) */
    estimate: number | null;
    /** 합의된 변경 · 추가 공사 합계 (감액은 음수) */
    changes: number;
    /** 최종 계약 금액 (변경 공사 반영) */
    contract: number;
    paid: number;
    outstanding: number;
  };
  lines: CloseLine[];
  cost: {
    planned: number | null;
    actual: number;
    /** 원가에 넣었지만 아직 결제 안 한 지출 */
    unpaid: number;
    /** 발주 요청만 된 지출 (원가에 넣지 않음) */
    requested: number;
  };
  profit: {
    planned: number | null;
    actual: number;
    plannedMargin: number | null;
    actualMargin: number | null;
  };
  warnings: string[];
}

export interface CloseInput {
  name: string;
  status: string;
  contractAmount: number;
  contractDate: Date | null;
  completedOn: Date | null;
  endDate: Date | null;
  customer: string | null;
  manager: string | null;
  estimate: {
    no: string;
    discountPct: number;
    items: { trade: string; qty: number; price: number; cost: number }[];
  } | null;
  changes: { total: number; cost: number }[];
  paid: number;
  expenses: { trade: string; amount: number; status: string }[];
  labor: number;
  asCost: number;
  asOpen: number;
}

const won = (v: number) => `${v.toLocaleString('ko-KR')}원`;
const margin = (profit: number | null, rev: number | null) =>
  profit == null || !rev ? null : profit / rev;

/** 마감 정산 계산 (순수 함수, 시험용으로 따로 뺀다) */
export function buildClose(x: CloseInput): CloseSnapshot {
  const tradeKey = (t: string) =>
    (TRADES as readonly string[]).includes(t) ? t : OTHER;
  const planned = new Map<string, number>();
  // 견적에 원가를 하나도 안 적었으면 예상 비교를 하지 않는다 (예상 이익이 부풀려 보임)
  const plan =
    !!x.estimate && x.estimate.items.some((i) => i.cost > 0 && i.qty > 0);
  if (x.estimate) {
    // 할인은 판매가에만 걸리고 원가는 그대로
    for (const i of x.estimate.items) {
      const k = tradeKey(i.trade);
      planned.set(k, (planned.get(k) ?? 0) + Math.round(i.qty * i.cost));
    }
  }
  const actual = new Map<string, number>();
  let unpaid = 0;
  let requested = 0;
  let requestedN = 0;
  let unpaidN = 0;
  for (const e of x.expenses) {
    if (e.status === 'REQUESTED') {
      requested += e.amount;
      requestedN++;
      continue;
    }
    const k = tradeKey(e.trade);
    actual.set(k, (actual.get(k) ?? 0) + e.amount);
    if (e.status !== 'PAID') {
      unpaid += e.amount;
      unpaidN++;
    }
  }
  const lines: CloseLine[] = [];
  for (const t of TRADES) {
    const p = planned.get(t);
    const a = actual.get(t) ?? 0;
    if (!p && !a) continue;
    lines.push({
      key: t,
      label: t,
      planned: plan ? withVat(p ?? 0) : null,
      actual: a,
    });
  }
  const changeCost = x.changes.reduce((a, c) => a + c.cost, 0);
  if (x.changes.length)
    lines.push({
      key: 'change',
      label: '변경 · 추가 공사',
      planned: withVat(changeCost),
      actual: 0,
    });
  if (x.labor)
    lines.push({
      key: 'labor',
      label: '인건비 (출역)',
      planned: null,
      actual: x.labor,
    });
  if (x.asCost)
    lines.push({
      key: 'as',
      label: 'A/S 처리비',
      planned: null,
      actual: x.asCost,
    });

  const estTotal = x.estimate
    ? estimateTotals(x.estimate.items, x.estimate.discountPct).total
    : null;
  const changes = x.changes.reduce((a, c) => a + c.total, 0);
  const plannedRev = estTotal == null || !plan ? null : estTotal + changes;
  const plannedCost = plan
    ? lines.reduce((a, l) => a + (l.planned ?? 0), 0)
    : null;
  const actualCost = lines.reduce((a, l) => a + l.actual, 0);
  const plannedProfit =
    plannedRev == null || plannedCost == null ? null : plannedRev - plannedCost;
  const actualProfit = x.contractAmount - actualCost;
  const outstanding = Math.max(0, x.contractAmount - x.paid);

  const warnings: string[] = [];
  if (outstanding)
    warnings.push(`받지 못한 돈 ${won(outstanding)}이 남아 있어요.`);
  if (requestedN)
    warnings.push(
      `발주 요청만 된 지출 ${requestedN}건(${won(requested)})은 원가에 넣지 않았어요.`,
    );
  if (unpaidN)
    warnings.push(
      `아직 결제 안 한 지출 ${unpaidN}건(${won(unpaid)})이 있어요. 원가에는 넣었어요.`,
    );
  if (x.asOpen) warnings.push(`처리 중인 A/S ${x.asOpen}건이 있어요.`);
  if (!x.estimate)
    warnings.push('계약 견적이 없어 견적 때 예상과 비교할 수 없어요.');
  else if (!plan)
    warnings.push(
      '계약 견적에 원가가 적혀 있지 않아 견적 때 예상과 비교할 수 없어요.',
    );
  if (!actualCost)
    warnings.push('기록된 지출 · 인건비가 없어요. 원가가 0원으로 잡혀요.');

  return {
    projectName: x.name,
    customer: x.customer,
    manager: x.manager,
    contractDate: iso(x.contractDate),
    completedOn: iso(x.completedOn ?? x.endDate),
    estimateNo: x.estimate?.no ?? null,
    revenue: {
      estimate: estTotal,
      changes,
      contract: x.contractAmount,
      paid: x.paid,
      outstanding,
    },
    lines,
    cost: { planned: plannedCost, actual: actualCost, unpaid, requested },
    profit: {
      planned: plannedProfit,
      actual: actualProfit,
      plannedMargin: margin(plannedProfit, plannedRev),
      actualMargin: margin(actualProfit, x.contractAmount),
    },
    warnings,
  };
}

/** 마감 뒤 바뀐 숫자 (계약 · 입금 · 원가) */
function drift(a: CloseSnapshot, b: CloseSnapshot) {
  const out: { label: string; from: number; to: number }[] = [];
  const add = (label: string, from: number, to: number) => {
    if (from !== to) out.push({ label, from, to });
  };
  add('계약 금액', a.revenue.contract, b.revenue.contract);
  add('입금', a.revenue.paid, b.revenue.paid);
  add('실제 원가', a.cost.actual, b.cost.actual);
  return out;
}

/**
 * 현장 마감 정산 (메뉴 fin · 원가 권한).
 * 준공한 현장의 최종 매출 · 공종별 실제 원가를 견적 때 예상과 비교하고, '마감 확정'으로 그 숫자를 굳힌다.
 * 마감 뒤 지출 · 입금이 더 붙으면 '마감 뒤 바뀜'으로 보이고, 다시 마감하거나 마감을 풀 수 있다.
 */
@Injectable()
export class CloseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** 지금 기록 기준 정산 (굳히지 않음) */
  async live(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        status: true,
        contractAmount: true,
        contractDate: true,
        completedOn: true,
        endDate: true,
        lead: { select: { name: true } },
        manager: { select: { name: true } },
        estimate: {
          select: {
            no: true,
            discountPct: true,
            items: {
              select: { trade: true, qty: true, price: true, cost: true },
            },
          },
        },
        changeOrders: {
          where: { status: 'APPROVED' },
          select: { total: true, cost: true },
        },
        payments: { select: { amount: true } },
        expenses: { select: { trade: true, amount: true, status: true } },
        payDays: { select: { units: true, rate: true } },
        asTickets: { select: { status: true, cost: true } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const snap = buildClose({
      name: p.name,
      status: p.status,
      contractAmount: p.contractAmount,
      contractDate: p.contractDate,
      completedOn: p.completedOn,
      endDate: p.endDate,
      customer: p.lead?.name ?? null,
      manager: p.manager?.name ?? null,
      estimate: p.estimate,
      changes: p.changeOrders,
      paid: p.payments.reduce((a, x) => a + x.amount, 0),
      expenses: p.expenses,
      labor: p.payDays.reduce((a, x) => a + Math.round(x.units * x.rate), 0),
      asCost: p.asTickets
        .filter((t) => t.status !== 'CANCELED')
        .reduce((a, t) => a + (t.cost ?? 0), 0),
      asOpen: p.asTickets.filter(
        (t) => t.status === 'RECEIVED' || t.status === 'SCHEDULED',
      ).length,
    });
    return { status: p.status, snap };
  }

  /** 현장 마감 정산 화면: 지금 계산 · 확정된 마감 · 마감 뒤 바뀐 것 · 지난 기록 */
  async get(projectId: string) {
    const { status, snap } = await this.live(projectId);
    const all = await this.prisma.projectClose.findMany({
      where: { projectId },
      orderBy: { version: 'desc' },
    });
    const names = await this.userNames(
      all.flatMap((c) => [c.closedBy, c.reopenedBy]),
    );
    const view = (c: (typeof all)[number]) => ({
      id: c.id,
      version: c.version,
      status: c.status,
      closedOn: iso(c.closedOn),
      closedAt: c.closedAt.toISOString(),
      closedBy: c.closedBy ? (names[c.closedBy] ?? null) : null,
      note: c.note,
      reopenedAt: c.reopenedAt?.toISOString() ?? null,
      reopenedBy: c.reopenedBy ? (names[c.reopenedBy] ?? null) : null,
      reopenNote: c.reopenNote,
      snapshot: c.snapshot as unknown as CloseSnapshot,
    });
    const active = all.find((c) => c.status === 'ACTIVE');
    return {
      projectStatus: status,
      canClose: DONE_STATUS.includes(status),
      live: snap,
      active: active ? view(active) : null,
      drift: active
        ? drift(active.snapshot as unknown as CloseSnapshot, snap)
        : [],
      history: all.filter((c) => c.status !== 'ACTIVE').map(view),
    };
  }

  /** 마감 확정. 확인할 것(warnings)이 있으면 confirm 이 있어야 하고, 이미 마감됐으면 replace 로 다시 마감 */
  async close(
    u: AuthUser,
    projectId: string,
    d: { note?: string; confirm?: boolean; replace?: boolean },
  ) {
    const { status, snap } = await this.live(projectId);
    if (!DONE_STATUS.includes(status))
      throw new BadRequestException(
        '준공한 현장만 마감할 수 있어요. 먼저 준공 확인을 받아 주세요.',
      );
    if (snap.warnings.length && !d.confirm)
      throw new BadRequestException(
        `확인할 것이 있어요: ${snap.warnings.join(' ')}`,
      );
    const cur = await this.prisma.projectClose.findFirst({
      where: { projectId, status: 'ACTIVE' },
    });
    if (cur && !d.replace)
      throw new BadRequestException(
        '이미 마감한 현장이에요. 바뀐 숫자로 다시 마감하려면 다시 마감을 눌러 주세요.',
      );
    const last = await this.prisma.projectClose.findFirst({
      where: { projectId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const version = (last?.version ?? 0) + 1;
    await this.prisma.$transaction(async (tx) => {
      if (cur)
        await tx.projectClose.update({
          where: { id: cur.id },
          data: { status: 'REPLACED' },
        });
      await tx.projectClose.create({
        data: {
          projectId,
          version,
          closedOn: new Date(`${kstToday()}T00:00:00Z`),
          snapshot: snap as unknown as Prisma.InputJsonValue,
          note: d.note?.trim() || null,
          closedBy: u.id,
        },
      });
    });
    await this.audit.log({
      actor: u,
      action: 'project.close',
      target: 'Project',
      targetId: projectId,
      diff: {
        version,
        contract: snap.revenue.contract,
        cost: snap.cost.actual,
        profit: snap.profit.actual,
        replaced: cur?.version ?? null,
      },
    });
    return this.get(projectId);
  }

  /** 마감 풀기 (지출을 고쳐야 할 때). 이유를 남긴다 */
  async reopen(u: AuthUser, projectId: string, note: string) {
    const cur = await this.prisma.projectClose.findFirst({
      where: { projectId, status: 'ACTIVE' },
    });
    if (!cur) throw new BadRequestException('마감한 정산이 없어요.');
    await this.prisma.projectClose.update({
      where: { id: cur.id },
      data: {
        status: 'REOPENED',
        reopenedAt: new Date(),
        reopenedBy: u.id,
        reopenNote: note.trim(),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'project.reopen',
      target: 'Project',
      targetId: projectId,
      diff: { version: cur.version, note },
    });
    return this.get(projectId);
  }

  /** 마감한 현장 id (수금 · 손익 화면 표시용) */
  async closedIds(ids: string[]) {
    const r = await this.prisma.projectClose.findMany({
      where: { projectId: { in: ids }, status: 'ACTIVE' },
      select: { projectId: true },
    });
    return new Set(r.map((x) => x.projectId));
  }

  /**
   * 마감 정산 목록: 그 해 마감한 현장(확정 숫자) · 월별 합계, 그리고 준공했는데 아직 마감 안 한 현장(지금 숫자).
   */
  async list(year?: string) {
    const y = /^\d{4}$/.test(year ?? '') ? year! : kstToday().slice(0, 4);
    const rows = await this.prisma.projectClose.findMany({
      where: {
        status: 'ACTIVE',
        closedOn: {
          gte: new Date(`${y}-01-01T00:00:00Z`),
          lt: new Date(`${Number(y) + 1}-01-01T00:00:00Z`),
        },
      },
      orderBy: { closedOn: 'desc' },
    });
    const closed = rows.map((c) => {
      const s = c.snapshot as unknown as CloseSnapshot;
      return {
        projectId: c.projectId,
        version: c.version,
        closedOn: iso(c.closedOn)!,
        name: s.projectName,
        customer: s.customer,
        manager: s.manager,
        completedOn: s.completedOn,
        contract: s.revenue.contract,
        outstanding: s.revenue.outstanding,
        plannedCost: s.cost.planned,
        cost: s.cost.actual,
        plannedProfit: s.profit.planned,
        plannedMargin: s.profit.plannedMargin,
        profit: s.profit.actual,
        margin: s.profit.actualMargin,
      };
    });
    const months = Array.from({ length: 12 }, (_, i) => {
      const m = `${y}-${String(i + 1).padStart(2, '0')}`;
      const r = closed.filter((c) => c.closedOn.startsWith(m));
      return {
        month: m,
        count: r.length,
        contract: r.reduce((a, c) => a + c.contract, 0),
        cost: r.reduce((a, c) => a + c.cost, 0),
        profit: r.reduce((a, c) => a + c.profit, 0),
      };
    });
    const sum = (f: (c: (typeof closed)[number]) => number) =>
      closed.reduce((a, c) => a + f(c), 0);
    const withPlan = closed.filter((c) => c.plannedCost != null);

    // 준공했는데 마감 안 한 현장
    const done = await this.prisma.project.findMany({
      where: {
        deletedAt: null,
        status: { in: ['COMPLETED', 'AFTER_SERVICE'] },
        closes: { none: { status: 'ACTIVE' } },
      },
      select: { id: true },
      orderBy: { completedOn: 'desc' },
      take: 100,
    });
    const waiting: {
      projectId: string;
      name: string;
      customer: string | null;
      completedOn: string | null;
      contract: number;
      outstanding: number;
      cost: number;
      profit: number;
      margin: number | null;
      warnings: number;
    }[] = [];
    for (const p of done) {
      const { snap } = await this.live(p.id);
      waiting.push({
        projectId: p.id,
        name: snap.projectName,
        customer: snap.customer,
        completedOn: snap.completedOn,
        contract: snap.revenue.contract,
        outstanding: snap.revenue.outstanding,
        cost: snap.cost.actual,
        profit: snap.profit.actual,
        margin: snap.profit.actualMargin,
        warnings: snap.warnings.length,
      });
    }

    return {
      year: y,
      closed,
      months,
      waiting,
      totals: {
        count: closed.length,
        contract: sum((c) => c.contract),
        cost: sum((c) => c.cost),
        profit: sum((c) => c.profit),
        // 예상과 비교는 견적이 있는 현장끼리만
        plannedProfit: withPlan.reduce((a, c) => a + (c.plannedProfit ?? 0), 0),
        actualOfPlanned: withPlan.reduce((a, c) => a + c.profit, 0),
        plannedCount: withPlan.length,
      },
    };
  }

  private async userNames(ids: (string | null)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return {} as Record<string, string>;
    const us = await this.prisma.user.findMany({
      where: { id: { in: uniq } },
      select: { id: true, name: true },
    });
    return Object.fromEntries(us.map((x) => [x.id, x.name])) as Record<
      string,
      string
    >;
  }
}
