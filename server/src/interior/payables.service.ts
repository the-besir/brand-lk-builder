import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { VENDOR_PAY_TERMS, payDueOf } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { decryptField } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (v: string, n: number) =>
  new Date(day(v).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const monthEnd = (v: string) =>
  new Date(Date.UTC(Number(v.slice(0, 4)), Number(v.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);
/** 줄 돈 = 발주 완료 · 입고 (요청만 된 건 아직 줄 돈이 아님) */
const OWED = ['ORDERED', 'RECEIVED'] as const;

export type PayState = 'OVERDUE' | 'TODAY' | 'WEEK' | 'MONTH' | 'LATER';
export function payState(due: string, today: string): PayState {
  if (due < today) return 'OVERDUE';
  if (due === today) return 'TODAY';
  if (due <= addDays(today, 7)) return 'WEEK';
  if (due <= monthEnd(today)) return 'MONTH';
  return 'LATER';
}

/**
 * 협력업체 지급 일정 · 정산 (발주 · 지출 메뉴 '지급 일정' 탭, 원가 권한).
 * 발주 완료 · 입고된 지출이 줄 돈이고, 지급 예정일은 직접 정한 날(payDue) 또는 업체 결제 조건으로 계산한다.
 * 골라서 한꺼번에 지급 완료로 바꾸고, 달마다 업체별로 준 돈을 모아 명세서를 뽑는다.
 */
@Injectable()
export class PayablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private guard(u: AuthUser) {
    if (!u.canSeeCost)
      throw new ForbiddenException(
        '지급 일정은 원가 열람 권한이 있어야 볼 수 있어요.',
      );
  }

  /** 줄 돈 전체 (예정일 · 상태 계산) */
  async owed(today = kstToday()) {
    const rows = await this.prisma.expense.findMany({
      where: { status: { in: [...OWED] } },
      select: {
        id: true,
        date: true,
        trade: true,
        item: true,
        amount: true,
        status: true,
        payDue: true,
        memo: true,
        project: { select: { id: true, name: true } },
        vendor: {
          select: {
            id: true,
            name: true,
            trade: true,
            payTerm: true,
            bankAccountEnc: true,
          },
        },
      },
    });
    return rows
      .map((e) => {
        const due = e.payDue
          ? iso(e.payDue)!
          : payDueOf(iso(e.date)!, e.vendor?.payTerm);
        return {
          id: e.id,
          date: iso(e.date)!,
          trade: e.trade,
          item: e.item,
          amount: e.amount,
          status: e.status,
          memo: e.memo,
          due,
          dueSet: !!e.payDue,
          state: payState(due, today),
          project: e.project,
          vendor: e.vendor,
        };
      })
      .sort(
        (a, b) => a.due.localeCompare(b.due) || a.date.localeCompare(b.date),
      );
  }

  async list(u: AuthUser) {
    this.guard(u);
    const today = kstToday();
    const items = await this.owed(today);
    const month = today.slice(0, 7);
    const paid = await this.prisma.expense.groupBy({
      by: ['vendorId'],
      where: {
        status: 'PAID',
        paidAt: { gte: day(`${month}-01`), lte: day(monthEnd(today)) },
      },
      _sum: { amount: true },
      _count: true,
    });
    const paidBy = new Map(
      paid.map((p) => [p.vendorId ?? '', p._sum.amount ?? 0]),
    );

    // 업체별로 묶기 (업체 없는 지출은 '업체 미지정' 한 묶음)
    const groups = new Map<
      string,
      {
        vendorId: string | null;
        name: string;
        trade: string | null;
        payTerm: string | null;
        payTermLabel: string;
        bankAccount: string | null;
        total: number;
        overdue: number;
        dueWeek: number;
        paidThisMonth: number;
        items: Omit<(typeof items)[number], 'vendor'>[];
      }
    >();
    for (const { vendor: v, ...it } of items) {
      const k = v?.id ?? '';
      let g = groups.get(k);
      if (!g) {
        g = {
          vendorId: v?.id ?? null,
          name: v?.name ?? '업체 미지정',
          trade: v?.trade ?? null,
          payTerm: v?.payTerm ?? null,
          payTermLabel:
            VENDOR_PAY_TERMS[v?.payTerm as keyof typeof VENDOR_PAY_TERMS] ??
            VENDOR_PAY_TERMS.ON_ORDER,
          bankAccount: v ? decryptField(v.bankAccountEnc) : null,
          total: 0,
          overdue: 0,
          dueWeek: 0,
          paidThisMonth: paidBy.get(k) ?? 0,
          items: [],
        };
        groups.set(k, g);
      }
      g.total += it.amount;
      if (it.state === 'OVERDUE') g.overdue += it.amount;
      if (it.state === 'OVERDUE' || it.state === 'TODAY' || it.state === 'WEEK')
        g.dueWeek += it.amount;
      g.items.push(it);
    }
    const vendors = [...groups.values()].sort(
      (a, b) =>
        (a.items[0]?.due ?? '').localeCompare(b.items[0]?.due ?? '') ||
        b.total - a.total,
    );
    const sum = (f: (s: string) => boolean) =>
      items.filter((i) => f(i.state)).reduce((a, i) => a + i.amount, 0);
    return {
      today,
      vendors,
      totals: {
        overdue: sum((s) => s === 'OVERDUE'),
        today: sum((s) => s === 'TODAY'),
        week: sum((s) => s === 'OVERDUE' || s === 'TODAY' || s === 'WEEK'),
        month: sum((s) => s !== 'LATER'),
        all: sum(() => true),
        count: items.length,
        paidThisMonth: paid.reduce((a, p) => a + (p._sum.amount ?? 0), 0),
      },
    };
  }

  /** 골라서 한꺼번에 지급 완료 */
  async pay(
    u: AuthUser,
    d: { ids: string[]; paidAt?: string; method?: string },
  ) {
    this.guard(u);
    const ids = [...new Set(d.ids)];
    if (!ids.length) throw new BadRequestException('지급할 건을 골라 주세요.');
    const paidAt = d.paidAt?.slice(0, 10) ?? kstToday();
    if (paidAt > kstToday())
      throw new BadRequestException('지급일은 오늘이나 그 전으로 적어 주세요.');
    const rows = await this.prisma.expense.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, amount: true, item: true },
    });
    if (rows.length !== ids.length)
      throw new BadRequestException(
        '찾지 못한 지출이 있어요. 화면을 새로 고쳐 주세요.',
      );
    const bad = rows.filter(
      (r) => !(OWED as readonly string[]).includes(r.status),
    );
    if (bad.length)
      throw new BadRequestException(
        `발주 완료 · 입고된 건만 지급할 수 있어요: ${bad.map((b) => b.item).join(', ')}`,
      );
    await this.prisma.expense.updateMany({
      where: { id: { in: ids }, status: { in: [...OWED] } },
      data: {
        status: 'PAID',
        paidAt: day(paidAt),
        method: d.method ?? '계좌이체',
      },
    });
    const total = rows.reduce((a, r) => a + r.amount, 0);
    await this.audit.log({
      actor: u,
      action: 'expense.pay',
      target: 'Expense',
      targetId: ids[0],
      diff: { ids, count: ids.length, total, paidAt, method: d.method },
    });
    return this.list(u);
  }

  /** 월별 업체 정산: 그 달에 지급 완료한 것을 업체별로 */
  async month(u: AuthUser, month: string) {
    this.guard(u);
    if (!/^\d{4}-\d{2}$/.test(month))
      throw new BadRequestException('달을 YYYY-MM 으로 적어 주세요.');
    const rows = await this.prisma.expense.findMany({
      where: {
        status: 'PAID',
        paidAt: { gte: day(`${month}-01`), lte: day(monthEnd(`${month}-01`)) },
      },
      orderBy: [{ paidAt: 'asc' }, { date: 'asc' }],
      select: {
        id: true,
        date: true,
        paidAt: true,
        trade: true,
        item: true,
        amount: true,
        method: true,
        project: { select: { id: true, name: true } },
        vendor: { select: { id: true, name: true, trade: true } },
      },
    });
    const groups = new Map<
      string,
      {
        vendorId: string | null;
        name: string;
        trade: string | null;
        count: number;
        total: number;
        items: {
          id: string;
          date: string;
          paidAt: string;
          trade: string;
          item: string;
          amount: number;
          method: string | null;
          project: string;
        }[];
      }
    >();
    for (const r of rows) {
      const k = r.vendor?.id ?? '';
      let g = groups.get(k);
      if (!g) {
        g = {
          vendorId: r.vendor?.id ?? null,
          name: r.vendor?.name ?? '업체 미지정',
          trade: r.vendor?.trade ?? null,
          count: 0,
          total: 0,
          items: [],
        };
        groups.set(k, g);
      }
      g.count++;
      g.total += r.amount;
      g.items.push({
        id: r.id,
        date: iso(r.date)!,
        paidAt: iso(r.paidAt)!,
        trade: r.trade,
        item: r.item,
        amount: r.amount,
        method: r.method,
        project: r.project?.name ?? '사무실',
      });
    }
    const vendors = [...groups.values()].sort((a, b) => b.total - a.total);
    return {
      month,
      vendors,
      total: vendors.reduce((a, v) => a + v.total, 0),
    };
  }
}
