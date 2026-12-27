import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  DUE_RULE,
  PAYMENT_DEFAULT_SCHEDULE,
  dueByRule,
  milestoneState,
  splitByRatio,
  type DueRuleKey,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateMilestoneDto,
  CreatePaymentDto,
  UpdatePaymentDto,
  UpdateMilestoneDto,
} from './billing.dto';

type Db = PrismaService | Prisma.TransactionClient;
type DatesOf = {
  contractDate: Date | null;
  startDate: Date | null;
  endDate: Date | null;
  /** 6번째 공정 시작일 (공정표가 있을 때). 중도금 예정일 */
  midDate?: Date | null;
};

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
export const isRule = (r: string | null): r is DueRuleKey =>
  !!r && r in DUE_RULE;

export function dueFor(rule: DueRuleKey, p: DatesOf) {
  const d = dueByRule(rule, {
    contractDate: iso(p.contractDate),
    startDate: iso(p.startDate),
    endDate: iso(p.endDate),
    midDate: iso(p.midDate ?? null),
  });
  return d ? day(d) : null;
}

/** 공정표의 6번째 공정 시작일 (명세: 중도금 = 6번째 공정 시작). 공정이 6개보다 적으면 null */
export async function midDateOf(db: Db, projectId: string) {
  const t = await db.scheduleTask.findFirst({
    where: { projectId },
    orderBy: [{ sort: 'asc' }, { startDate: 'asc' }],
    skip: 5,
    select: { startDate: true },
  });
  return t?.startDate ?? null;
}

/** 계약 전환 때 기본 수금 일정(10 · 30 · 30 · 30)을 만든다. 계약 금액이 0 이면 만들지 않는다 */
export async function createDefaultMilestones(
  db: Db,
  p: DatesOf & { id: string; contractAmount: number },
) {
  if (p.contractAmount <= 0) return 0;
  const amounts = splitByRatio(
    p.contractAmount,
    PAYMENT_DEFAULT_SCHEDULE.map((s) => s.ratio),
  );
  await db.paymentMilestone.createMany({
    data: PAYMENT_DEFAULT_SCHEDULE.map((s, i) => ({
      projectId: p.id,
      sort: i,
      label: s.label,
      ratio: s.ratio,
      amount: amounts[i],
      dueRule: s.rule,
      dueDate: dueFor(s.rule, p),
    })),
  });
  return PAYMENT_DEFAULT_SCHEDULE.length;
}

/** 현장 날짜나 공정표가 바뀌면 규칙이 있는 회차의 예정일을 다시 계산한다 */
export async function syncDueDates(db: Db, p0: DatesOf & { id: string }) {
  const p = { ...p0, midDate: await midDateOf(db, p0.id) };
  const ms = await db.paymentMilestone.findMany({
    where: { projectId: p.id, dueRule: { not: null } },
  });
  for (const m of ms) {
    if (!isRule(m.dueRule)) continue;
    const next = dueFor(m.dueRule, p);
    if (iso(next) !== iso(m.dueDate)) {
      await db.paymentMilestone.update({
        where: { id: m.id },
        data: { dueDate: next },
      });
    }
  }
}

/**
 * 수금: 현장별 회차 · 입금 기록, 전체 수금 현황.
 * 현장 화면(메뉴 proj)에서 보고 기록하고, 전체 현황은 수금 · 손익(메뉴 fin, 원가 메뉴)에서 본다.
 */
@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** 현장 하나의 수금 현황 */
  async detail(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        contractAmount: true,
        contractDate: true,
        startDate: true,
        endDate: true,
        milestones: { orderBy: { sort: 'asc' } },
        payments: { orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }] },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const today = kstToday();
    const paidOf = (mid: string) =>
      p.payments
        .filter((x) => x.milestoneId === mid)
        .reduce((a, x) => a + x.amount, 0);
    const milestones = p.milestones.map((m) => {
      const paid = paidOf(m.id);
      return {
        ...m,
        paid,
        state: milestoneState(
          { amount: m.amount, paid, dueDate: iso(m.dueDate) },
          today,
        ),
      };
    });
    const users = await this.userNames(p.payments.map((x) => x.by));
    const paid = p.payments.reduce((a, x) => a + x.amount, 0);
    const scheduled = milestones.reduce((a, m) => a + m.amount, 0);
    const overdue = milestones
      .filter((m) => m.state === 'OVERDUE')
      .reduce((a, m) => a + Math.max(0, m.amount - m.paid), 0);
    return {
      projectId: p.id,
      contractAmount: p.contractAmount,
      milestones,
      payments: p.payments.map((x) => ({
        ...x,
        byName: x.by ? (users[x.by] ?? null) : null,
      })),
      totals: {
        contract: p.contractAmount,
        scheduled,
        paid,
        outstanding: Math.max(0, p.contractAmount - paid),
        overdue,
        /** 회차 합계와 계약 금액의 차이 (변경 계약 뒤 다시 나누기 안내) */
        gap: p.contractAmount - scheduled,
      },
    };
  }

  /** 기본 수금 일정 만들기 (회차가 하나도 없을 때만) */
  async createDefault(u: AuthUser, projectId: string) {
    const p = await this.project(projectId);
    const n = await this.prisma.paymentMilestone.count({
      where: { projectId },
    });
    if (n) throw new BadRequestException('이미 수금 일정이 있어요.');
    if (p.contractAmount <= 0)
      throw new BadRequestException('먼저 계약 금액을 넣어 주세요.');
    await createDefaultMilestones(this.prisma, p);
    await this.audit.log({
      actor: u,
      action: 'billing.default',
      target: 'Project',
      targetId: projectId,
      diff: { contractAmount: p.contractAmount },
    });
    return this.detail(projectId);
  }

  async addMilestone(u: AuthUser, projectId: string, d: CreateMilestoneDto) {
    const p = await this.project(projectId);
    const last = await this.prisma.paymentMilestone.findFirst({
      where: { projectId },
      orderBy: { sort: 'desc' },
      select: { sort: true },
    });
    const rule = d.dueRule && isRule(d.dueRule) ? d.dueRule : null;
    const m = await this.prisma.paymentMilestone.create({
      data: {
        projectId,
        sort: (last?.sort ?? -1) + 1,
        label: d.label.trim(),
        ratio: d.ratio ?? null,
        amount:
          d.amount ??
          (d.ratio ? Math.round((p.contractAmount * d.ratio) / 100) : 0),
        dueRule: rule,
        dueDate: d.dueDate ? day(d.dueDate) : rule ? dueFor(rule, p) : null,
        memo: d.memo?.trim() || null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'billing.milestone.create',
      target: 'PaymentMilestone',
      targetId: m.id,
      diff: { projectId, label: m.label, amount: m.amount },
    });
    return this.detail(projectId);
  }

  /** 회차 고치기. 예정일을 직접 넣으면 규칙(dueRule)을 끊고, 규칙을 고르면 그 규칙으로 다시 계산한다 */
  async updateMilestone(
    u: AuthUser,
    projectId: string,
    mid: string,
    d: UpdateMilestoneDto,
  ) {
    const p = await this.project(projectId);
    const m = await this.prisma.paymentMilestone.findFirst({
      where: { id: mid, projectId },
    });
    if (!m) throw new NotFoundException('수금 회차를 찾지 못했어요.');
    const data: Prisma.PaymentMilestoneUpdateInput = {
      label: d.label?.trim(),
      memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
    };
    if (d.ratio !== undefined) {
      data.ratio = d.ratio;
      if (d.ratio !== null && d.amount === undefined)
        data.amount = Math.round((p.contractAmount * d.ratio) / 100);
    }
    if (d.amount !== undefined) {
      data.amount = d.amount;
      if (d.ratio === undefined) data.ratio = null; // 금액을 직접 정하면 비율과 끊는다
    }
    if (d.dueRule !== undefined) {
      const rule = d.dueRule && isRule(d.dueRule) ? d.dueRule : null;
      data.dueRule = rule;
      if (rule) data.dueDate = dueFor(rule, p);
    }
    if (d.dueDate !== undefined) {
      data.dueDate = d.dueDate ? day(d.dueDate) : null;
      data.dueRule = null;
    }
    await this.prisma.paymentMilestone.update({ where: { id: mid }, data });
    await this.audit.log({
      actor: u,
      action: 'billing.milestone.update',
      target: 'PaymentMilestone',
      targetId: mid,
      diff: { ...d },
    });
    return this.detail(projectId);
  }

  /** 회차 지우기. 그 회차에 붙은 입금 기록은 '회차 없음'으로 남는다 */
  async removeMilestone(u: AuthUser, projectId: string, mid: string) {
    const r = await this.prisma.paymentMilestone.deleteMany({
      where: { id: mid, projectId },
    });
    if (!r.count) throw new NotFoundException('수금 회차를 찾지 못했어요.');
    await this.audit.log({
      actor: u,
      action: 'billing.milestone.delete',
      target: 'PaymentMilestone',
      targetId: mid,
      diff: { projectId },
    });
    return this.detail(projectId);
  }

  /**
   * 계약 금액이 바뀐 뒤(변경 계약) 비율이 있는 회차를 다시 나눈다.
   * 입금이 이미 있는 회차는 그대로 두고, 남은 금액을 입금 없는 비율 회차끼리 비율대로 나눈다.
   */
  async redistribute(u: AuthUser, projectId: string) {
    const d = await this.detail(projectId);
    const fixed = d.milestones.filter((m) => m.ratio === null || m.paid > 0);
    const open = d.milestones.filter((m) => m.ratio !== null && m.paid === 0);
    if (!open.length)
      throw new BadRequestException(
        '다시 나눌 회차가 없어요. 입금이 없는 비율 회차만 다시 나눠요.',
      );
    const rest =
      d.contractAmount -
      fixed.reduce((a, m) => a + Math.max(m.amount, m.paid), 0);
    if (rest < 0)
      throw new BadRequestException(
        '이미 정해진 회차 합계가 계약 금액보다 커요. 회차 금액을 직접 고쳐 주세요.',
      );
    const amounts = splitByRatio(
      rest,
      open.map((m) => m.ratio ?? 0),
    );
    await this.prisma.$transaction(
      open.map((m, i) =>
        this.prisma.paymentMilestone.update({
          where: { id: m.id },
          data: { amount: amounts[i] },
        }),
      ),
    );
    await this.audit.log({
      actor: u,
      action: 'billing.redistribute',
      target: 'Project',
      targetId: projectId,
      diff: { contractAmount: d.contractAmount, rest },
    });
    return this.detail(projectId);
  }

  async addPayment(u: AuthUser, projectId: string, d: CreatePaymentDto) {
    await this.project(projectId);
    if (d.milestoneId) {
      const m = await this.prisma.paymentMilestone.findFirst({
        where: { id: d.milestoneId, projectId },
        select: { id: true },
      });
      if (!m) throw new NotFoundException('이 현장의 수금 회차가 아니에요.');
    }
    const x = await this.prisma.payment.create({
      data: {
        projectId,
        milestoneId: d.milestoneId || null,
        amount: d.amount,
        paidAt: day(d.paidAt),
        method: d.method ?? '계좌이체',
        memo: d.memo?.trim() || null,
        evidence: d.evidence ?? null,
        evidenceOn: d.evidence ? day(d.paidAt) : null,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'billing.payment.create',
      target: 'Payment',
      targetId: x.id,
      diff: { projectId, amount: x.amount, milestoneId: x.milestoneId },
    });
    return this.detail(projectId);
  }

  async updatePayment(
    u: AuthUser,
    projectId: string,
    pid: string,
    d: UpdatePaymentDto,
  ) {
    const x = await this.prisma.payment.findFirst({
      where: { id: pid, projectId },
    });
    if (!x) throw new NotFoundException('입금 기록을 찾지 못했어요.');
    if (d.milestoneId) {
      const m = await this.prisma.paymentMilestone.findFirst({
        where: { id: d.milestoneId, projectId },
        select: { id: true },
      });
      if (!m) throw new NotFoundException('이 현장의 수금 회차가 아니에요.');
    }
    const paidAt = d.paidAt === undefined ? x.paidAt : day(d.paidAt);
    const y = await this.prisma.payment.update({
      where: { id: pid },
      data: {
        milestoneId: d.milestoneId,
        amount: d.amount,
        paidAt,
        method: d.method,
        memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
        evidence: d.evidence,
        // 증빙 종류가 그대로면 발행일 · 승인번호를 건드리지 않는다
        ...(d.evidence !== undefined && d.evidence !== x.evidence
          ? { evidenceNo: null, evidenceOn: d.evidence ? paidAt : null }
          : {}),
      },
    });
    const pick = (p: typeof x) => ({
      milestoneId: p.milestoneId,
      amount: p.amount,
      paidAt: iso(p.paidAt),
      method: p.method,
      memo: p.memo,
      evidence: p.evidence,
    });
    await this.audit.log({
      actor: u,
      action: 'billing.payment.update',
      target: 'Payment',
      targetId: pid,
      diff: { projectId, from: pick(x), to: pick(y) },
    });
    return this.detail(projectId);
  }

  async removePayment(u: AuthUser, projectId: string, pid: string) {
    const x = await this.prisma.payment.findFirst({
      where: { id: pid, projectId },
    });
    if (!x) throw new NotFoundException('입금 기록을 찾지 못했어요.');
    await this.prisma.payment.delete({ where: { id: pid } });
    await this.audit.log({
      actor: u,
      action: 'billing.payment.delete',
      target: 'Payment',
      targetId: pid,
      diff: { projectId, amount: x.amount, paidAt: iso(x.paidAt) },
    });
    return this.detail(projectId);
  }

  /** 현장별 입금 합계 (현장 목록의 수금률) */
  async paidByProject(ids: string[]) {
    if (!ids.length) return {} as Record<string, number>;
    const g = await this.prisma.payment.groupBy({
      by: ['projectId'],
      where: { projectId: { in: ids } },
      _sum: { amount: true },
    });
    return Object.fromEntries(
      g.map((x) => [x.projectId, x._sum.amount ?? 0]),
    ) as Record<string, number>;
  }

  /**
   * 수금 · 손익 화면: 진행 현장별 계약 · 입금 · 미수 · 예정 원가 · 실지출 · 예상 이익, 연체 · 30일 안 예정 회차, 최근 12개월 월별 입금 · 지출.
   * 금액은 모두 VAT 포함 기준(계약 · 수금 · 지출을 같은 기준으로 비교한다).
   */
  async overview() {
    const today = kstToday();
    const in30 = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const projects = await this.prisma.project.findMany({
      where: { deletedAt: null, status: { not: 'AFTER_SERVICE' } },
      select: {
        id: true,
        name: true,
        status: true,
        contractAmount: true,
        endDate: true,
        lead: { select: { name: true } },
        milestones: { orderBy: { sort: 'asc' } },
        payments: { select: { amount: true, milestoneId: true } },
        expenses: { select: { amount: true, status: true } },
        payDays: { select: { units: true, rate: true } },
        estimate: { select: { items: { select: { qty: true, cost: true } } } },
        changeOrders: {
          where: { status: 'APPROVED' },
          select: { cost: true },
        },
        closes: { where: { status: 'ACTIVE' }, select: { id: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const due: {
      projectId: string;
      project: string;
      customer: string | null;
      id: string;
      label: string;
      dueDate: string | null;
      amount: number;
      remaining: number;
      state: string;
    }[] = [];
    const rows = projects.map((p) => {
      const paid = p.payments.reduce((a, x) => a + x.amount, 0);
      for (const m of p.milestones) {
        const mp = p.payments
          .filter((x) => x.milestoneId === m.id)
          .reduce((a, x) => a + x.amount, 0);
        const state = milestoneState(
          { amount: m.amount, paid: mp, dueDate: iso(m.dueDate) },
          today,
        );
        const dd = iso(m.dueDate);
        if (state === 'OVERDUE' || (state !== 'PAID' && dd && dd <= in30)) {
          due.push({
            projectId: p.id,
            project: p.name,
            customer: p.lead?.name ?? null,
            id: m.id,
            label: m.label,
            dueDate: dd,
            amount: m.amount,
            remaining: Math.max(0, m.amount - mp),
            state,
          });
        }
      }
      // 손익: 예정 원가 = 계약 견적의 원가 합계, 실지출 = 발주 완료 이후 지출(요청만 된 건 뺌), 예상 이익 = 계약 − 더 큰 쪽
      // 합의된 변경 · 추가 공사의 원가도 예정 원가에 더한다
      const changeCost = p.changeOrders.reduce((a, o) => a + o.cost, 0);
      const planned = p.estimate
        ? p.estimate.items.reduce((a, i) => a + Math.round(i.qty * i.cost), 0) +
          changeCost
        : p.changeOrders.length
          ? changeCost
          : null;
      // 인건비 = 이 현장에 붙은 출역(일당 × 일수). 실지출에 더한다
      const labor = p.payDays.reduce(
        (a, x) => a + Math.round(x.units * x.rate),
        0,
      );
      const spent =
        p.expenses
          .filter((x) => x.status !== 'REQUESTED')
          .reduce((a, x) => a + x.amount, 0) + labor;
      const requested = p.expenses
        .filter((x) => x.status === 'REQUESTED')
        .reduce((a, x) => a + x.amount, 0);
      const paidOut = p.expenses
        .filter((x) => x.status === 'PAID')
        .reduce((a, x) => a + x.amount, 0);
      const profit = p.contractAmount - Math.max(planned ?? 0, spent);
      return {
        id: p.id,
        name: p.name,
        status: p.status,
        customer: p.lead?.name ?? null,
        contract: p.contractAmount,
        paid,
        outstanding: Math.max(0, p.contractAmount - paid),
        planned,
        spent,
        labor,
        requested,
        paidOut,
        profit,
        margin: p.contractAmount ? profit / p.contractAmount : null,
        closed: p.closes.length > 0,
      };
    });
    due.sort((a, b) =>
      (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'),
    );

    // 최근 12개월 월별 입금 (한국 날짜 기준, paidAt 은 날짜만)
    const from = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    from.setUTCMonth(from.getUTCMonth() - 11);
    const pays = await this.prisma.payment.findMany({
      where: { paidAt: { gte: from } },
      select: { amount: true, paidAt: true },
    });
    // 최근 30일에 받았거나 적은 입금 (날짜를 지난달로 적어도 방금 적은 것은 보인다)
    const ago30 = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86_400_000);
    const got = await this.prisma.payment.findMany({
      where: { OR: [{ paidAt: { gte: ago30 } }, { createdAt: { gte: ago30 } }] },
      select: {
        id: true,
        projectId: true,
        milestoneId: true,
        amount: true,
        paidAt: true,
        method: true,
        milestone: { select: { label: true } },
        project: { select: { name: true, lead: { select: { name: true } } } },
      },
      orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    const outs = await this.prisma.expense.findMany({
      where: { status: 'PAID', paidAt: { gte: from } },
      select: { amount: true, paidAt: true },
    });
    // 급여 지급(지급 완료일 기준, 세전 = 기본 + 수당)도 나간 돈으로 센다
    const wages = await this.prisma.payStub.findMany({
      where: { status: 'PAID', paidAt: { gte: from } },
      select: { base: true, extra: true, paidAt: true },
    });
    // 월별: 입금(받은 돈)과 지출(결제 완료일 기준 나간 돈). 둘 다 VAT 포함
    const months: { month: string; amount: number; spent: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(from);
      d.setUTCMonth(from.getUTCMonth() + i);
      months.push({ month: d.toISOString().slice(0, 7), amount: 0, spent: 0 });
    }
    for (const x of pays) {
      const m = months.find((k) => k.month === iso(x.paidAt)!.slice(0, 7));
      if (m) m.amount += x.amount;
    }
    for (const x of outs) {
      const m = x.paidAt
        ? months.find((k) => k.month === iso(x.paidAt)!.slice(0, 7))
        : null;
      if (m) m.spent += x.amount;
    }
    for (const x of wages) {
      const m = x.paidAt
        ? months.find((k) => k.month === iso(x.paidAt)!.slice(0, 7))
        : null;
      if (m) m.spent += x.base + x.extra;
    }
    const active = rows.filter(
      (r) => r.status !== 'COMPLETED' || r.outstanding > 0,
    );
    return {
      today,
      projects: active,
      due,
      received: got.map((x) => ({
        id: x.id,
        projectId: x.projectId,
        project: x.project.name,
        customer: x.project.lead?.name ?? null,
        milestoneId: x.milestoneId,
        label: x.milestone?.label ?? null,
        amount: x.amount,
        paidAt: iso(x.paidAt),
        method: x.method,
      })),
      months,
      totals: {
        contract: active.reduce((a, r) => a + r.contract, 0),
        paid: active.reduce((a, r) => a + r.paid, 0),
        outstanding: active.reduce((a, r) => a + r.outstanding, 0),
        overdue: due
          .filter((x) => x.state === 'OVERDUE')
          .reduce((a, x) => a + x.remaining, 0),
        thisMonth: months[months.length - 1].amount,
        thisMonthSpent: months[months.length - 1].spent,
        spent: active.reduce((a, r) => a + r.spent, 0),
        requested: active.reduce((a, r) => a + r.requested, 0),
        profit: active.reduce((a, r) => a + r.profit, 0),
      },
    };
  }

  private async project(id: string) {
    const p = await this.prisma.project.findUnique({
      where: { id },
      select: {
        id: true,
        contractAmount: true,
        contractDate: true,
        startDate: true,
        endDate: true,
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    return { ...p, midDate: await midDateOf(this.prisma, id) };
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
