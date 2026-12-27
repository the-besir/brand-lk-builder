import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { INCOME_CATS_DEFAULT } from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { day, iso, kstToday } from '../work-lib';
import type {
  SpendIncomeCatsDto,
  SpendIncomeDto,
  SpendRoundToggleDto,
} from './spend.dto';
import { daysBetween, inRange } from './spend.lib';
import { SK, SpendStore } from './spend.store';

type Cat = { name: string; active: boolean };
type State = '입금' | '미수' | '연체' | '일부';

/**
 * 수입 관리: 현장 수금(입금 · 남은 회차)과 기타수입(SpendIncome)을 한 줄로 이어 본다. 원가 열람 권한이 있어야 본다.
 * 회차 입금 확인 · 취소는 수금 기록(Payment)을 만들고 지우므로 수금 · 손익(fin) 쓰기 권한도 본다.
 */
@Injectable()
export class SpendIncomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly store: SpendStore,
  ) {}

  private async needCost(u: AuthUser) {
    const w = await this.store.who(u);
    if (!w.boss)
      throw new ForbiddenException('수입은 대표 · 총괄만 볼 수 있어요.');
  }

  private async needWrite(u: AuthUser) {
    await this.needCost(u);
    const w = await this.store.who(u);
    if (!w.write)
      throw new ForbiddenException('지출 관리 수정 권한이 있어야 적어요.');
  }

  async cats(): Promise<Cat[]> {
    return this.store.setting<Cat[]>(
      SK.incomeCats,
      INCOME_CATS_DEFAULT.map((name) => ({ name, active: true })),
    );
  }

  async list(u: AuthUser, q: Record<string, string | undefined>) {
    await this.needCost(u);
    const today = kstToday();
    const { from, to } = q;
    const range =
      from || to
        ? {
            ...(from ? { gte: day(from) } : {}),
            ...(to ? { lte: day(to) } : {}),
          }
        : undefined;
    const [pays, ms, others, cats] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          project: { deletedAt: null },
          ...(range ? { paidAt: range } : {}),
        },
        orderBy: { paidAt: 'desc' },
        include: {
          milestone: { select: { label: true } },
          project: { select: { name: true } },
        },
      }),
      this.prisma.paymentMilestone.findMany({
        where: { project: { deletedAt: null } },
        orderBy: [{ dueDate: 'asc' }, { sort: 'asc' }],
        include: {
          payments: { select: { amount: true } },
          project: { select: { name: true } },
        },
      }),
      this.prisma.spendIncome.findMany({
        where: range ? { date: range } : {},
        orderBy: { date: 'desc' },
      }),
      this.cats(),
    ]);
    const names = await this.store.names(others.map((o) => o.by));
    const rows: {
      key: string;
      id: string;
      roundId?: string;
      src: 'site' | 'round' | 'other';
      type: string;
      date: string | null;
      when: string | null;
      projectId: string | null;
      title: string;
      label: string;
      amount: number;
      method: string | null;
      evidence: string | null;
      issued: boolean;
      memo: string | null;
      state: State;
      daysLate: number;
    }[] = [];
    for (const p of pays)
      rows.push({
        key: `p:${p.id}`,
        id: p.id,
        ...(p.milestoneId ? { roundId: p.milestoneId } : {}),
        src: 'site',
        type: p.milestoneId ? '회차' : '입금',
        date: iso(p.paidAt),
        when: null,
        projectId: p.projectId,
        title: p.project.name,
        label: p.milestone?.label ?? p.memo ?? '입금',
        amount: p.amount,
        method: p.method,
        evidence: p.evidence,
        issued: !!p.evidence && p.evidence !== 'NONE',
        memo: p.memo,
        state: '입금',
        daysLate: 0,
      });
    let noDue = 0;
    for (const m of ms) {
      const paid = m.payments.reduce((a, x) => a + x.amount, 0);
      const left = m.amount - paid;
      if (left <= 0) continue;
      const due = m.dueDate ? iso(m.dueDate) : null;
      if (!due) noDue++;
      if (due ? !inRange(due, from, to) : !!(from || to)) continue;
      const late = due && due < today ? daysBetween(due, today) : 0;
      rows.push({
        key: `m:${m.id}`,
        id: m.id,
        roundId: m.id,
        src: 'round',
        type: '회차',
        date: due,
        when: due ? (late ? `예정 · ${late}일 지남` : '예정') : null,
        projectId: m.projectId,
        title: m.project.name,
        label: m.label,
        amount: left,
        method: null,
        evidence: null,
        issued: false,
        memo: m.memo,
        state: late ? '연체' : paid > 0 ? '일부' : '미수',
        daysLate: late,
      });
    }
    for (const o of others) {
      const d = iso(o.date);
      const late = !o.received && d < today ? daysBetween(d, today) : 0;
      rows.push({
        key: `o:${o.id}`,
        id: o.id,
        src: 'other',
        type: '기타수입',
        date: d,
        when: o.received ? null : late ? `예정 · ${late}일 지남` : '예정',
        projectId: null,
        title: o.cat,
        label: o.memo ?? o.cat,
        amount: o.amount,
        method: o.method,
        evidence: o.evidence,
        issued: o.issued,
        memo: o.memo,
        state: o.received ? '입금' : late ? '연체' : '미수',
        daysLate: late,
      });
    }
    rows.sort((a, b) => (b.date ?? '9').localeCompare(a.date ?? '9'));
    const tot = (f: (r: (typeof rows)[number]) => boolean) => {
      const l = rows.filter(f);
      return { amount: l.reduce((a, r) => a + r.amount, 0), count: l.length };
    };
    return {
      today,
      rows,
      others: others.map((o) => ({
        id: o.id,
        date: iso(o.date),
        cat: o.cat,
        amount: o.amount,
        method: o.method,
        vat: o.vat,
        evidence: o.evidence,
        issued: o.issued,
        memo: o.memo,
        received: o.received,
        by: o.by,
        byName: o.by ? (names[o.by] ?? null) : null,
        createdAt: o.createdAt.toISOString(),
      })),
      cats,
      noDue,
      totals: {
        received: tot((r) => r.state === '입금'),
        receivable: tot((r) => r.state !== '입금'),
        overdue: tot((r) => r.state === '연체'),
        other: tot((r) => r.src === 'other' && r.state === '입금'),
        otherPending: tot((r) => r.src === 'other' && r.state !== '입금'),
      },
    };
  }

  private data(d: SpendIncomeDto) {
    return {
      date: day(d.date),
      cat: d.cat.trim(),
      amount: d.amount,
      method: d.method ?? '계좌이체',
      vat: d.vat ?? '없음',
      evidence: d.evidence ?? '발급안함',
      memo: d.memo?.trim() || null,
      issued: d.issued ?? false,
      received: d.received ?? true,
    };
  }

  async add(u: AuthUser, d: SpendIncomeDto) {
    await this.needWrite(u);
    const x = await this.prisma.spendIncome.create({
      data: { ...this.data(d), by: u.id },
    });
    await this.audit.log({
      actor: u,
      action: 'spend.income.create',
      target: 'SpendIncome',
      targetId: x.id,
      diff: { cat: x.cat, amount: x.amount },
    });
    return { ok: true, id: x.id };
  }

  private async one(id: string) {
    const x = await this.prisma.spendIncome.findUnique({ where: { id } });
    if (!x) throw new NotFoundException('수입을 찾지 못했어요.');
    return x;
  }

  async update(u: AuthUser, id: string, d: SpendIncomeDto) {
    await this.needWrite(u);
    const cur = await this.one(id);
    await this.prisma.spendIncome.update({ where: { id }, data: this.data(d) });
    await this.audit.log({
      actor: u,
      action: 'spend.income.update',
      target: 'SpendIncome',
      targetId: id,
      diff: { from: { amount: cur.amount, cat: cur.cat }, to: { ...d } },
    });
    return { ok: true };
  }

  async remove(u: AuthUser, id: string) {
    await this.needWrite(u);
    const cur = await this.one(id);
    await this.prisma.spendIncome.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'spend.income.delete',
      target: 'SpendIncome',
      targetId: id,
      diff: { cat: cur.cat, amount: cur.amount },
    });
    return { ok: true };
  }

  async toggle(u: AuthUser, id: string) {
    await this.needWrite(u);
    const cur = await this.one(id);
    await this.prisma.spendIncome.update({
      where: { id },
      data: { received: !cur.received },
    });
    await this.audit.log({
      actor: u,
      action: 'spend.income.toggle',
      target: 'SpendIncome',
      targetId: id,
      diff: { received: !cur.received },
    });
    return { ok: true };
  }

  /** 현장 회차: 남은 돈을 오늘 계좌이체로 받은 것으로 적거나, 입금 한 건을 취소한다 */
  async toggleRound(u: AuthUser, roundId: string, d: SpendRoundToggleDto) {
    await this.needWrite(u);
    const w = await this.store.who(u);
    if (!w.full && u.access.fin !== 'WRITE')
      throw new ForbiddenException(
        '수금 기록은 수금 · 손익 쓰기 권한이 있어야 바꿔요.',
      );
    const m = await this.prisma.paymentMilestone.findUnique({
      where: { id: roundId },
      include: { payments: { select: { id: true, amount: true } } },
    });
    if (!m) throw new NotFoundException('수금 회차를 찾지 못했어요.');
    if (d.cancelPaymentId) {
      const p = m.payments.find((x) => x.id === d.cancelPaymentId);
      if (!p) throw new NotFoundException('입금 기록을 찾지 못했어요.');
      await this.prisma.payment.delete({ where: { id: p.id } });
      await this.audit.log({
        actor: u,
        action: 'payment.delete',
        target: 'Payment',
        targetId: p.id,
        diff: { milestoneId: m.id, amount: p.amount, from: 'spend' },
      });
      return { ok: true };
    }
    const left = m.amount - m.payments.reduce((a, x) => a + x.amount, 0);
    if (left <= 0) throw new BadRequestException('이미 다 받은 회차예요.');
    const amount = Math.min(left, d.amount || left);
    const p = await this.prisma.payment.create({
      data: {
        projectId: m.projectId,
        milestoneId: m.id,
        amount,
        paidAt: day(kstToday()),
        method: '계좌이체',
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'payment.create',
      target: 'Payment',
      targetId: p.id,
      diff: { milestoneId: m.id, amount, from: 'spend' },
    });
    return { ok: true };
  }

  async setCats(u: AuthUser, d: SpendIncomeCatsDto) {
    await this.needWrite(u);
    const names = d.cats.map((c) => c.name.trim());
    if (names.some((n) => !n))
      throw new BadRequestException('이름이 빈 분류가 있어요.');
    if (new Set(names).size !== names.length)
      throw new BadRequestException('이름이 같은 분류가 있어요.');
    if (!d.cats.length)
      throw new BadRequestException('분류는 하나 이상 남겨 주세요.');
    // 이름을 바꾸면 이미 적은 수입의 분류도 같이 바꾼다
    for (const c of d.cats)
      if (c.was && c.was !== c.name.trim())
        await this.prisma.spendIncome.updateMany({
          where: { cat: c.was },
          data: { cat: c.name.trim() },
        });
    const list: Cat[] = d.cats.map((c) => ({
      name: c.name.trim(),
      active: c.active,
    }));
    await this.store.put(u, SK.incomeCats, list);
    await this.audit.log({
      actor: u,
      action: 'spend.income.cats',
      target: 'Setting',
      targetId: SK.incomeCats,
      diff: { names },
    });
    return list;
  }
}
