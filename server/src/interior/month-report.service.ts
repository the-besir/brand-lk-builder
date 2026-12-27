import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  DEDUCTIBLE,
  milestoneState,
  purchaseEvidenceOf,
  salesEvidenceOf,
  vatSplit,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { CloseService } from './close.service';
import { PayablesService } from './payables.service';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** YYYY-MM 의 첫날 · 마지막 날 */
export function monthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new BadRequestException('달을 YYYY-MM 으로 골라 주세요.');
  const [y, m] = month.split('-').map(Number);
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from: `${month}-01`, to };
}
/** 앞 달 YYYY-MM */
export const prevMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
export const monthLabel = (month: string) =>
  `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;

export interface MonthInput {
  month: string;
  today: string;
  payments: {
    amount: number;
    projectId: string;
    evidence: string | null;
    method: string | null;
  }[];
  /** 그 달 지출일의 원가(발주 완료 이후) */
  expenses: {
    amount: number;
    /** 비어 있으면 사무실 지출 (합계에만 들어가요) */
    projectId: string | null;
    trade: string;
    evidence: string | null;
    method: string | null;
    fileKinds: string[];
  }[];
  /** 그 달 지급 완료한 업체 대금 */
  vendorPaid: number[];
  /** 그 달 출역 (인건비 원가) */
  labor: { projectId: string | null; amount: number }[];
  /** 그 달 급여 명세 */
  stubs: { net: number; paid: boolean }[];
  /** 그 달 지급한 급여 (명세 달과 상관없이 지급일 기준) */
  payrollPaid: number[];
  projects: Record<
    string,
    {
      name: string;
      status: string;
      contract: number;
      paid: number;
      cost: number;
      profit: number;
      margin: number | null;
    }
  >;
  balances: {
    receivable: number;
    receivableOverdue: number;
    owed: number;
    owedOverdue: number;
    payrollUnpaid: number;
  };
  events: {
    contracts: { name: string; amount: number }[];
    completed: string[];
    leads: number;
  };
}

/** 월마감 숫자 (순수 함수). 금액은 VAT 포함, 부가세만 공급가 · 세액으로 나눈다 */
export function buildMonth(x: MonthInput) {
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  const { from, to } = monthRange(x.month);
  // 매출(입금)
  const salesSplit = x.payments.map((p) => vatSplit(p.amount));
  const salesMissing = x.payments.filter(
    (p) => !salesEvidenceOf(p.evidence, p.method),
  ).length;
  // 원가 (지출 + 인건비)
  const purch = x.expenses.map((e) => {
    const ev = purchaseEvidenceOf(e.evidence, e.method, e.fileKinds);
    return { ...e, ...vatSplit(e.amount), ev };
  });
  const expenseTotal = sum(x.expenses.map((e) => e.amount));
  const laborTotal = sum(x.labor.map((l) => l.amount));
  const byTrade = new Map<string, number>();
  for (const e of x.expenses)
    byTrade.set(e.trade, (byTrade.get(e.trade) ?? 0) + e.amount);
  if (laborTotal) byTrade.set('인건비(출역)', laborTotal);
  // 현장별
  const ids = new Set([
    ...x.payments.map((p) => p.projectId),
    ...x.expenses.map((e) => e.projectId).filter((v): v is string => !!v),
    ...x.labor.map((l) => l.projectId).filter((v): v is string => !!v),
  ]);
  const projects = [...ids]
    .map((id) => {
      const p = x.projects[id];
      const sales = sum(
        x.payments.filter((v) => v.projectId === id).map((v) => v.amount),
      );
      const cost =
        sum(x.expenses.filter((v) => v.projectId === id).map((v) => v.amount)) +
        sum(x.labor.filter((v) => v.projectId === id).map((v) => v.amount));
      return {
        id,
        name: p?.name ?? '(지운 현장)',
        status: p?.status ?? null,
        sales,
        cost,
        contract: p?.contract ?? 0,
        paidAll: p?.paid ?? 0,
        costAll: p?.cost ?? 0,
        profitAll: p?.profit ?? 0,
        marginAll: p?.margin ?? null,
      };
    })
    .sort((a, b) => b.sales + b.cost - (a.sales + a.cost));
  const unassignedLabor = sum(
    x.labor.filter((l) => !l.projectId).map((l) => l.amount),
  );

  const sales = sum(x.payments.map((p) => p.amount));
  const salesVat = sum(salesSplit.map((s) => s.vat));
  const inputVat = sum(
    purch.filter((p) => p.ev && DEDUCTIBLE.includes(p.ev)).map((p) => p.vat),
  );
  const lostVat = sum(
    purch.filter((p) => !p.ev || !DEDUCTIBLE.includes(p.ev)).map((p) => p.vat),
  );
  const vendorPaid = sum(x.vendorPaid);
  const payrollPaid = sum(x.payrollPaid);
  const warnings: string[] = [];
  if (salesMissing)
    warnings.push(`입금 중 매출 증빙을 안 정한 것 ${salesMissing}건`);
  const purchMissing = purch.filter((p) => !p.ev).length;
  if (purchMissing)
    warnings.push(`원가 중 매입 증빙을 확인 못 한 것 ${purchMissing}건`);
  const unpaidStubs = x.stubs.filter((s) => !s.paid).length;
  if (unpaidStubs)
    warnings.push(`이 달 급여 명세 중 아직 지급 안 한 것 ${unpaidStubs}장`);
  if (unassignedLabor)
    warnings.push(
      `현장을 안 정한 출역 ${unassignedLabor.toLocaleString('ko-KR')}원 (현장 원가에 안 들어감)`,
    );
  for (const p of projects)
    if (p.contract && p.profitAll < 0)
      warnings.push(`${p.name}: 지금까지 원가가 계약 금액보다 많아요`);
  if (x.today <= to)
    warnings.push('아직 끝나지 않은 달이라 숫자가 바뀔 수 있어요');

  return {
    month: x.month,
    label: monthLabel(x.month),
    from,
    to,
    partial: x.today <= to,
    sales: {
      total: sales,
      count: x.payments.length,
      supply: sum(salesSplit.map((s) => s.supply)),
      vat: salesVat,
    },
    cost: {
      expenses: expenseTotal,
      labor: laborTotal,
      total: expenseTotal + laborTotal,
      count: x.expenses.length,
      byTrade: [...byTrade]
        .map(([trade, amount]) => ({ trade, amount }))
        .sort((a, b) => b.amount - a.amount),
    },
    cash: {
      in: sales,
      vendorPaid,
      payrollPaid,
      net: sales - vendorPaid - payrollPaid,
    },
    vat: { salesVat, inputVat, payable: salesVat - inputVat, lostVat },
    payroll: {
      count: x.stubs.length,
      total: sum(x.stubs.map((s) => s.net)),
      unpaid: sum(x.stubs.filter((s) => !s.paid).map((s) => s.net)),
    },
    projects,
    balances: x.balances,
    events: {
      contracts: x.events.contracts,
      contractTotal: sum(x.events.contracts.map((c) => c.amount)),
      completed: x.events.completed,
      leads: x.events.leads,
    },
    warnings,
  };
}
export type MonthReport = ReturnType<typeof buildMonth>;

/** 마감 뒤 바뀐 숫자 (마감 때 굳힌 것과 지금) */
export function monthDiff(a: MonthReport, b: MonthReport) {
  const pairs: [string, number, number][] = [
    ['입금', a.sales.total, b.sales.total],
    ['원가', a.cost.total, b.cost.total],
    ['업체 지급', a.cash.vendorPaid, b.cash.vendorPaid],
    ['급여 지급', a.cash.payrollPaid, b.cash.payrollPaid],
  ];
  return pairs
    .filter(([, x, y]) => x !== y)
    .map(
      ([k, x, y]) =>
        `${k} ${x.toLocaleString('ko-KR')} → ${y.toLocaleString('ko-KR')}원`,
    );
}

/**
 * 월마감 리포트 (수금 · 손익 '월마감' 탭, 메뉴 fin + 원가 권한).
 * - 입금 · 원가(지출일 · 출역일 기준) · 현금 흐름(입금 − 업체 지급 − 급여 지급) · 부가세 예상 · 현장별 · 남은 돈 · 이 달 계약/준공
 * - 남은 돈(미수 · 업체 줄 돈 · 미지급 급여)은 '지금' 기준이라 마감 때 그대로 굳힌다
 * - 마감하면 숫자를 MonthClose 에 굳히고, 그 뒤 그 달 기록이 바뀌면 '마감 뒤 바뀜'으로 알려 준다. 다시 열기는 fin WRITE
 */
@Injectable()
export class MonthReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly closes: CloseService,
    private readonly payables: PayablesService,
  ) {}

  private guard(u: AuthUser, write = false) {
    const a = u.access.fin ?? 'NONE';
    if (a === 'NONE' || (write && a !== 'WRITE') || !u.canSeeCost)
      throw new ForbiddenException(
        '수금 · 손익 메뉴와 원가 열람 권한이 필요해요.',
      );
  }

  /** 지금 기록으로 계산 */
  async live(month: string, today = kstToday()) {
    const { from, to } = monthRange(month);
    const inMonth = { gte: day(from), lte: day(to) };
    const [
      payments,
      expenses,
      vendorPaid,
      labor,
      stubs,
      payrollPaid,
      contracts,
      completed,
      leads,
    ] = await Promise.all([
      this.prisma.payment.findMany({
        where: { paidAt: inMonth },
        select: { amount: true, projectId: true, evidence: true, method: true },
      }),
      this.prisma.expense.findMany({
        where: { status: { not: 'REQUESTED' }, date: inMonth },
        select: {
          amount: true,
          projectId: true,
          trade: true,
          evidence: true,
          method: true,
          files: { select: { kind: true } },
        },
      }),
      this.prisma.expense.findMany({
        where: { status: 'PAID', paidAt: inMonth },
        select: { amount: true },
      }),
      this.prisma.payDay.findMany({
        where: { date: inMonth },
        select: { projectId: true, units: true, rate: true },
      }),
      this.prisma.payStub.findMany({
        where: { month },
        select: { net: true, status: true },
      }),
      this.prisma.payStub.findMany({
        where: { status: 'PAID', paidAt: inMonth },
        select: { net: true },
      }),
      this.prisma.project.findMany({
        where: { deletedAt: null, contractDate: inMonth },
        select: { name: true, contractAmount: true },
        orderBy: { contractDate: 'asc' },
      }),
      this.prisma.project.findMany({
        where: { deletedAt: null, completedOn: inMonth },
        select: { name: true },
        orderBy: { completedOn: 'asc' },
      }),
      this.prisma.lead.count({
        where: {
          receivedAt: {
            gte: day(from),
            lt: new Date(day(to).getTime() + 86_400_000),
          },
        },
      }),
    ]);
    const ids = [
      ...new Set([
        ...payments.map((p) => p.projectId),
        ...expenses.map((e) => e.projectId).filter((v): v is string => !!v),
        ...labor.map((l) => l.projectId).filter((v): v is string => !!v),
      ]),
    ];
    const projects: MonthInput['projects'] = {};
    for (const id of ids) {
      const r = await this.closes.live(id).catch(() => null);
      if (!r) continue;
      projects[id] = {
        name: r.snap.projectName,
        status: r.status,
        contract: r.snap.revenue.contract,
        paid: r.snap.revenue.paid,
        cost: r.snap.cost.actual,
        profit: r.snap.profit.actual,
        margin: r.snap.profit.actualMargin,
      };
    }
    return buildMonth({
      month,
      today,
      payments,
      expenses: expenses.map(({ files, ...e }) => ({
        ...e,
        fileKinds: files.map((f) => f.kind),
      })),
      vendorPaid: vendorPaid.map((e) => e.amount),
      labor: labor.map((l) => ({
        projectId: l.projectId,
        amount: Math.round(l.units * l.rate),
      })),
      stubs: stubs.map((s) => ({ net: s.net, paid: s.status === 'PAID' })),
      payrollPaid: payrollPaid.map((s) => s.net),
      projects,
      balances: await this.balances(today),
      events: {
        contracts: contracts.map((c) => ({
          name: c.name,
          amount: c.contractAmount,
        })),
        completed: completed.map((c) => c.name),
        leads,
      },
    });
  }

  /** 남은 돈 (지금 기준) */
  private async balances(today: string): Promise<MonthInput['balances']> {
    const [ms, owed, stubs] = await Promise.all([
      this.prisma.paymentMilestone.findMany({
        where: {
          project: {
            status: {
              in: ['CONTRACTED', 'STARTED', 'IN_PROGRESS', 'COMPLETED'],
            },
          },
        },
        select: {
          amount: true,
          dueDate: true,
          payments: { select: { amount: true } },
        },
      }),
      this.payables.owed(today),
      this.prisma.payStub.aggregate({
        where: { status: 'DRAFT' },
        _sum: { net: true },
      }),
    ]);
    let receivable = 0;
    let receivableOverdue = 0;
    for (const m of ms) {
      const paid = m.payments.reduce((a, x) => a + x.amount, 0);
      const left = Math.max(0, m.amount - paid);
      if (!left) continue;
      receivable += left;
      if (
        milestoneState(
          { amount: m.amount, paid, dueDate: iso(m.dueDate) },
          today,
        ) === 'OVERDUE'
      )
        receivableOverdue += left;
    }
    return {
      receivable,
      receivableOverdue,
      owed: owed.reduce((a, e) => a + e.amount, 0),
      owedOverdue: owed
        .filter((e) => e.state === 'OVERDUE')
        .reduce((a, e) => a + e.amount, 0),
      payrollUnpaid: stubs._sum.net ?? 0,
    };
  }

  async get(u: AuthUser, monthIn?: string) {
    this.guard(u);
    const today = kstToday();
    const month = monthIn || prevMonth(today.slice(0, 7));
    const [live, prev, closed, list] = await Promise.all([
      this.live(month, today),
      this.live(prevMonth(month), today),
      this.prisma.monthClose.findUnique({ where: { month } }),
      this.prisma.monthClose.findMany({
        select: { month: true },
        orderBy: { month: 'desc' },
        take: 36,
      }),
    ]);
    let close: null | {
      closedAt: Date;
      byName: string | null;
      note: string | null;
      snapshot: MonthReport;
      changed: string[];
    } = null;
    if (closed) {
      const snap = closed.snapshot as unknown as MonthReport;
      const by = closed.closedBy
        ? await this.prisma.user.findUnique({
            where: { id: closed.closedBy },
            select: { name: true },
          })
        : null;
      close = {
        closedAt: closed.closedAt,
        byName: by?.name ?? null,
        note: closed.note,
        snapshot: snap,
        changed: monthDiff(snap, live),
      };
    }
    return {
      month,
      today,
      live,
      prev: {
        month: prev.month,
        label: prev.label,
        sales: prev.sales.total,
        cost: prev.cost.total,
        net: prev.cash.net,
        vat: prev.vat.payable,
      },
      close,
      closedMonths: list.map((r) => r.month),
      canClose: !live.partial,
    };
  }

  async close(u: AuthUser, month: string, note?: string) {
    this.guard(u, true);
    const today = kstToday();
    const live = await this.live(month, today);
    if (live.partial)
      throw new BadRequestException('달이 끝난 뒤에 마감할 수 있어요.');
    const had = await this.prisma.monthClose.findUnique({ where: { month } });
    if (had)
      throw new BadRequestException(
        '이미 마감한 달이에요. 다시 열고 마감해 주세요.',
      );
    await this.prisma.monthClose.create({
      data: {
        month,
        snapshot: live,
        note: note?.trim() || null,
        closedBy: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'month.close',
      target: 'MonthClose',
      targetId: month,
      diff: {
        sales: live.sales.total,
        cost: live.cost.total,
        net: live.cash.net,
      },
    });
    return this.get(u, month);
  }

  async reopen(u: AuthUser, month: string, note: string) {
    this.guard(u, true);
    monthRange(month);
    const had = await this.prisma.monthClose.findUnique({ where: { month } });
    if (!had) throw new BadRequestException('마감하지 않은 달이에요.');
    if (!note?.trim())
      throw new BadRequestException('다시 여는 까닭을 적어 주세요.');
    await this.prisma.monthClose.delete({ where: { month } });
    await this.audit.log({
      actor: u,
      action: 'month.reopen',
      target: 'MonthClose',
      targetId: month,
      diff: { note: note.trim(), snapshot: had.snapshot },
    });
    return this.get(u, month);
  }
}
