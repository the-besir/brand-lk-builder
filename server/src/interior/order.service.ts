import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ESTIMATE_VAT_RATE, TRADES } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { decryptField } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateOrdersDto } from './expense.dto';
import { VendorReviewService } from './vendor-review.service';
import { BudgetService } from './budget.service';

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const ymd = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : null;
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 발주 줄 (Expense.lines 에 그대로 남는다). cost 는 VAT 별도 원가 단가 */
export interface OrderLine {
  ref: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  cost: number;
}

/** 발주 계획 줄 (계약 견적 · 승인된 변경 공사) */
export interface PlanLine extends OrderLine {
  trade: string;
  space: string;
  /** 어디서 온 줄: 견적 · 변경 n */
  source: string;
  /** 이미 발주한 지출 */
  orderedIn: { id: string; status: string } | null;
}

/** 발주 금액(VAT 포함) = Σ 수량 × 원가 × 1.1 */
export function orderAmount(lines: Pick<OrderLine, 'qty' | 'cost'>[]) {
  return Math.round(
    lines.reduce((a, l) => a + l.qty * l.cost, 0) * (1 + ESTIMATE_VAT_RATE),
  );
}

/** 지출 품목 이름: "목공 발주 · 천장 외 2건" */
export function orderTitle(trade: string, lines: { name: string }[]) {
  const head = lines[0]?.name ?? '';
  const t = `${trade} 발주 · ${head}${lines.length > 1 ? ` 외 ${lines.length - 1}건` : ''}`;
  return t.length > 100 ? `${t.slice(0, 99)}…` : t;
}

const tradeOrder = (t: string) => {
  const i = (TRADES as readonly string[]).indexOf(t);
  return i < 0 ? 99 : i;
};

/**
 * 견적으로 발주 만들기 (메뉴 exp). 계약한 견적 줄과 승인된 변경 공사 줄을 공종별로 묶어 보여 주고,
 * 고른 줄을 공종 · 업체 하나당 발주 요청(Expense, REQUESTED) 하나로 만든다.
 * - 금액은 견적 원가 × 수량 × 1.1. 원가를 못 보는 직원에게는 금액을 숨기고, 만들 때 서버가 채운다
 * - 한 번 발주에 들어간 줄은 다시 고를 수 없다(그 지출을 지우면 다시 고를 수 있다)
 * - 업체 추천: 공정표의 그 공종 업체 → 이 현장에서 그 공종에 쓴 업체 → 그 공종 점수(평가 · 입고 문제 · A/S) 높은 업체
 * - 필요한 날: 공정표에서 그 공종이 처음 시작하는 날(끝나지 않은 일정)
 */
@Injectable()
export class OrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly budget: BudgetService,
    private readonly reviews: VendorReviewService,
  ) {}

  private async load(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        estimate: {
          select: {
            id: true,
            no: true,
            version: true,
            items: {
              orderBy: { sort: 'asc' },
              select: {
                id: true,
                space: true,
                trade: true,
                name: true,
                spec: true,
                unit: true,
                qty: true,
                cost: true,
              },
            },
          },
        },
        changeOrders: {
          where: { status: 'APPROVED' },
          orderBy: { seq: 'asc' },
          select: { id: true, seq: true, items: true },
        },
        tasks: {
          orderBy: { startDate: 'asc' },
          select: {
            trade: true,
            startDate: true,
            done: true,
            vendorId: true,
          },
        },
        expenses: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            trade: true,
            vendorId: true,
            status: true,
            amount: true,
            lines: true,
          },
        },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const ordered = new Map<string, { id: string; status: string }>();
    for (const e of p.expenses)
      for (const l of (e.lines as OrderLine[] | null) ?? [])
        if (l?.ref) ordered.set(l.ref, { id: e.id, status: e.status });

    const lines: PlanLine[] = [];
    for (const i of p.estimate?.items ?? []) {
      if (!(i.qty > 0)) continue;
      lines.push({
        ref: i.id,
        trade: i.trade,
        space: i.space,
        name: i.name,
        spec: i.spec,
        unit: i.unit,
        qty: i.qty,
        cost: i.cost,
        source: '견적',
        orderedIn: ordered.get(i.id) ?? null,
      });
    }
    for (const c of p.changeOrders) {
      const items =
        (c.items as {
          name: string;
          spec?: string | null;
          unit?: string;
          qty: number;
          price: number;
          cost?: number;
        }[]) ?? [];
      items.forEach((i, n) => {
        if (!(i.qty > 0) || i.price < 0) return; // 감액 줄은 발주할 것이 없다
        const ref = `c:${c.id}:${n}`;
        lines.push({
          ref,
          trade: '기타·관리',
          space: `변경 ${c.seq}`,
          name: i.name,
          spec: i.spec ?? null,
          unit: i.unit ?? '식',
          qty: i.qty,
          cost: Math.max(0, i.cost ?? 0),
          source: `변경 ${c.seq}`,
          orderedIn: ordered.get(ref) ?? null,
        });
      });
    }
    return { p, lines };
  }

  async plan(u: AuthUser, projectId: string) {
    const { p, lines } = await this.load(projectId);
    const trades = [...new Set(lines.map((l) => l.trade))].sort(
      (a, b) => tradeOrder(a) - tradeOrder(b),
    );
    const found = await this.prisma.vendor.findMany({
      where: { active: true, trade: { in: trades } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, trade: true, active: true },
    });
    // 업체 점수(평가 · 입고 문제 · A/S) 높은 순
    const scores = await this.reviews.scores(found.map((v) => v.id));
    const sc = (id: string) => scores.get(id)?.score ?? 0;
    const vendors = [...found].sort((a, b) => sc(b.id) - sc(a.id));
    const vendorById = new Map(
      (
        await this.prisma.vendor.findMany({
          where: {
            id: {
              in: [
                ...p.tasks.map((t) => t.vendorId),
                ...p.expenses.map((e) => e.vendorId),
              ].filter((x): x is string => !!x),
            },
          },
          select: { id: true, name: true, trade: true, active: true },
        })
      ).map((v) => [v.id, v]),
    );
    const today = kstToday();
    const hide = !u.canSeeCost;

    const groups = trades.map((trade) => {
      const ls = lines.filter((l) => l.trade === trade);
      const open = ls.filter((l) => !l.orderedIn);
      const tasks = p.tasks.filter((t) => t.trade === trade);
      const fromTask = tasks.find((t) => t.vendorId)?.vendorId;
      const fromExp = [...p.expenses]
        .reverse()
        .find((e) => e.trade === trade && e.vendorId)?.vendorId;
      const pick =
        [fromTask, fromExp]
          .map((id) => (id ? vendorById.get(id) : undefined))
          .find((v) => v?.active) ?? vendors.find((v) => v.trade === trade);
      const next = tasks.find((t) => !t.done);
      const needBy = next ? ymd(next.startDate) : null;
      const spent = p.expenses
        .filter((e) => e.trade === trade)
        .reduce((a, e) => a + e.amount, 0);
      return {
        trade,
        lines: ls.map((l) => ({ ...l, cost: hide ? null : l.cost })),
        planned: hide ? null : orderAmount(ls),
        open: hide ? null : orderAmount(open),
        openCount: open.length,
        /** 이 현장에서 이 공종으로 이미 잡힌 지출(발주 요청 포함) */
        spent: hide ? null : spent,
        orders: p.expenses.filter((e) => e.trade === trade).length,
        vendor: pick ? { id: pick.id, name: pick.name } : null,
        vendorFrom: pick
          ? pick.id === fromTask
            ? '공정표'
            : pick.id === fromExp
              ? '이 현장 지난 발주'
              : `점수 높은 업체 (${sc(pick.id)}점)`
          : null,
        needBy: needBy && needBy >= today ? needBy : null,
      };
    });
    return {
      project: { id: p.id, name: p.name },
      estimate: p.estimate
        ? { id: p.estimate.id, no: p.estimate.no, version: p.estimate.version }
        : null,
      changes: p.changeOrders.length,
      groups,
      total: {
        lines: lines.length,
        open: lines.filter((l) => !l.orderedIn).length,
        amount: hide ? null : orderAmount(lines.filter((l) => !l.orderedIn)),
      },
    };
  }

  async create(u: AuthUser, projectId: string, d: CreateOrdersDto) {
    const { lines } = await this.load(projectId);
    const byRef = new Map(lines.map((l) => [l.ref, l]));
    const seen = new Set<string>();
    const vendorIds = [
      ...new Set(
        d.groups.map((g) => g.vendorId).filter((x): x is string => !!x),
      ),
    ];
    const vs = await this.prisma.vendor.findMany({
      where: { id: { in: vendorIds } },
      select: { id: true },
    });
    if (vs.length !== vendorIds.length)
      throw new NotFoundException('협력업체를 찾지 못했어요.');

    const data: Prisma.ExpenseUncheckedCreateInput[] = d.groups.map((g) => {
      if (!g.refs.length)
        throw new BadRequestException('발주할 줄을 골라 주세요.');
      const ls = g.refs.map((r) => {
        const l = byRef.get(r);
        if (!l) throw new BadRequestException('견적에 없는 줄이 들어 있어요.');
        if (l.trade !== g.trade)
          throw new BadRequestException(
            `${l.name} 은(는) ${g.trade} 줄이 아니에요.`,
          );
        if (l.orderedIn || seen.has(r))
          throw new ConflictException(
            `${l.name} 은(는) 이미 발주했어요. 목록을 새로 불러 주세요.`,
          );
        seen.add(r);
        return {
          ref: l.ref,
          name: l.name,
          spec: l.spec,
          unit: l.unit,
          qty: l.qty,
          cost: l.cost,
        } satisfies OrderLine;
      });
      return {
        projectId,
        date: day(kstToday()),
        trade: g.trade,
        vendorId: g.vendorId || null,
        item: orderTitle(g.trade, ls),
        amount:
          u.canSeeCost && g.amount !== undefined ? g.amount : orderAmount(ls),
        status: 'REQUESTED',
        needBy: g.needBy ? day(g.needBy) : null,
        memo: g.memo?.trim() || null,
        lines: ls,
        requestedBy: u.id,
      };
    });
    const made = await this.prisma.$transaction(
      data.map((x) =>
        this.prisma.expense.create({ data: x, select: { id: true } }),
      ),
    );
    await this.audit.log({
      actor: u,
      action: 'expense.plan',
      target: 'Project',
      targetId: projectId,
      diff: {
        orders: d.groups.map((g, i) => ({
          id: made[i].id,
          trade: g.trade,
          lines: g.refs.length,
          amount: data[i].amount,
        })),
      },
    });
    await this.budget.check(projectId);
    return { ids: made.map((m) => m.id), count: made.length };
  }

  /** 발주서 (인쇄 · 업체에 보내는 문자 문구) */
  async sheet(u: AuthUser, id: string) {
    const e = await this.prisma.expense.findUnique({
      where: { id },
      include: {
        project: {
          select: {
            name: true,
            address: true,
            manager: { select: { name: true } },
          },
        },
        vendor: {
          select: {
            name: true,
            contactName: true,
            phoneEnc: true,
            trade: true,
          },
        },
      },
    });
    if (!e) throw new NotFoundException('발주를 찾지 못했어요.');
    const show = u.canSeeCost || e.requestedBy === u.id;
    const lines = ((e.lines as OrderLine[] | null) ?? []).map((l) => ({
      ...l,
      cost: show ? l.cost : null,
    }));
    return {
      id: e.id,
      date: ymd(e.date),
      needBy: ymd(e.needBy),
      trade: e.trade,
      item: e.item,
      status: e.status,
      memo: e.memo,
      amount: show ? e.amount : null,
      lines,
      project: {
        name: e.project?.name ?? '사무실',
        address: e.project?.address ?? null,
        manager: e.project?.manager?.name ?? null,
      },
      vendor: e.vendor
        ? {
            name: e.vendor.name,
            contactName: e.vendor.contactName,
            phone: decryptField(e.vendor.phoneEnc),
          }
        : null,
    };
  }
}
