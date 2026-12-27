import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  BOARD_TRADES,
  ESTIMATE_VAT_RATE,
  projectState,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { iso, kstToday } from '../work-lib';
import type { SettleNoteDto, SettlePlanDto } from './spend.dto';
import {
  daysBetween,
  inRange,
  margin,
  pct,
  roundState,
  supplyOf,
  vatPart,
} from './spend.lib';
import { SpendStore, type Rec, type Who } from './spend.store';

const siteSelect = {
  id: true,
  name: true,
  status: true,
  colorKey: true,
  contractAmount: true,
  contractDate: true,
  startDate: true,
  endDate: true,
  completedOn: true,
  leadId: true,
  manager: { select: { id: true, name: true } },
  estimate: {
    select: {
      version: true,
      discountPct: true,
      items: { select: { trade: true, qty: true, price: true, cost: true } },
    },
  },
  milestones: {
    orderBy: { sort: 'asc' },
    select: {
      id: true,
      label: true,
      amount: true,
      dueDate: true,
      payments: { select: { amount: true, paidAt: true } },
    },
  },
  payDays: { select: { units: true, rate: true } },
} satisfies Prisma.ProjectSelect;
type Site = Prisma.ProjectGetPayload<{ select: typeof siteSelect }>;
type Items = { trade: string; qty: number; price: number; cost: number }[];
type Note = {
  trade: string;
  plan: number | null;
  text: string | null;
  tags: string[];
  at: Date;
  by: string | null;
};

const TRADE_ORDER = BOARD_TRADES.map((t) => t.name);
const tradeSort = (a: string, b: string) => {
  const x = TRADE_ORDER.indexOf(a);
  const y = TRADE_ORDER.indexOf(b);
  return (x < 0 ? 999 : x) - (y < 0 ? 999 : y) || a.localeCompare(b);
};
const isMisc = (r: Rec) => r.kind === '경비' || !r.trade;
const STATE_GROUP = (s: string) => {
  const k = projectState(s as Parameters<typeof projectState>[0]);
  return k === 'HALTED' ? 'IN_PROGRESS' : k;
};

/**
 * 현장 정산 · 손익 보고 (지출 관리의 정산 · 손익 탭, 프로젝트 정산 탭).
 * 금액은 모두 부가세 포함 원이 기본이고, vat=supply 면 공급가로 바꿔 준다(지출은 부가세 구분, 계약 · 수금은 포함으로 본다).
 * - 실지출: 발주 요청(REQUESTED)을 뺀 지출 + 출근부 인건비. 지급 확인: 결제 확인(PAID) + 출근부 인건비
 * - 실행가: 직접 적은 값이 없으면 견적 원가 × 1.1 (원가 경고와 같은 기준)
 * - 이익 · 예상 수익은 프로젝트 손익 권한(원가 열람 + settle.pnl)이 있어야 준다
 */
@Injectable()
export class SpendReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly store: SpendStore,
  ) {}

  private async needSettle(u: AuthUser) {
    const w = await this.store.who(u);
    if (!w.settle)
      throw new ForbiddenException('정산은 대표 · 총괄만 볼 수 있어요.');
    return w;
  }

  /** 계약한 견적, 없으면 그 손님의 가장 최근 견적(초안) */
  private async estimates(sites: Site[]) {
    const out = new Map<
      string,
      {
        basis: 'estimate' | 'draft';
        version: number;
        items: Items;
        disc: number;
      }
    >();
    const need = sites.filter((s) => !s.estimate && s.leadId);
    const drafts = need.length
      ? await this.prisma.estimate.findMany({
          where: { leadId: { in: need.map((s) => s.leadId!) } },
          orderBy: { version: 'desc' },
          select: {
            leadId: true,
            version: true,
            discountPct: true,
            items: {
              select: { trade: true, qty: true, price: true, cost: true },
            },
          },
        })
      : [];
    for (const s of sites) {
      if (s.estimate)
        out.set(s.id, {
          basis: 'estimate',
          version: s.estimate.version,
          items: s.estimate.items,
          disc: s.estimate.discountPct,
        });
      else {
        const d = drafts.find((x) => x.leadId === s.leadId);
        if (d)
          out.set(s.id, {
            basis: 'draft',
            version: d.version,
            items: d.items,
            disc: d.discountPct,
          });
      }
    }
    return out;
  }

  /** 현장 하나의 셈 (목록 · 상세가 같이 쓴다) */
  private core(
    s: Site,
    est:
      | { basis: string; version: number; items: Items; disc: number }
      | undefined,
    spends: Rec[],
    notes: Note[],
    sv: boolean,
    today: string,
  ) {
    const vatIn = (v: number) => Math.round(v * (1 + ESTIMATE_VAT_RATE));
    const sup = (v: number) => supplyOf(sv, v);
    const amt = (r: Rec) => supplyOf(sv, r.amount, r.vatType);
    const estBy = new Map<string, number>();
    const planBy = new Map<string, number>();
    for (const i of est?.items ?? []) {
      estBy.set(
        i.trade,
        (estBy.get(i.trade) ?? 0) + i.qty * i.price * (1 - est!.disc / 100),
      );
      planBy.set(i.trade, (planBy.get(i.trade) ?? 0) + i.qty * i.cost);
    }
    const estimateTrade = (t: string) => sup(vatIn(estBy.get(t) ?? 0));
    const estimate = [...estBy.keys()].reduce(
      (a, t) => a + estimateTrade(t),
      0,
    );
    const hasContract = s.contractAmount > 0;
    const contract = sup(s.contractAmount);
    const budget = hasContract ? contract : estimate;
    const labor = s.payDays.reduce(
      (a, d) => a + Math.round(d.units * d.rate),
      0,
    );
    const used = spends.filter((r) => r.status !== 'REQUESTED');
    const sum = (l: Rec[]) => l.reduce((a, r) => a + amt(r), 0);
    const spent = sum(used) + labor;
    const paidOut = sum(used.filter((r) => r.status === 'PAID')) + labor;
    const requested = sum(spends.filter((r) => r.status === 'REQUESTED'));
    const rounds = s.milestones.map((m) => {
      const paid = m.payments.reduce((a, p) => a + p.amount, 0);
      const due = m.dueDate ? iso(m.dueDate) : null;
      const last = m.payments
        .map((p) => iso(p.paidAt))
        .sort()
        .at(-1);
      return {
        id: m.id,
        label: m.label,
        amount: m.amount,
        due,
        paid,
        paidOn: paid > 0 ? (last ?? null) : null,
        state: roundState(m.amount, paid, due, today),
      };
    });
    const received = sup(rounds.reduce((a, r) => a + r.paid, 0));
    const receivable = sup(
      rounds.reduce((a, r) => a + Math.max(0, r.amount - r.paid), 0),
    );
    const noteBy = new Map(notes.map((n) => [n.trade, n]));
    const tradeNames = new Set([
      ...estBy.keys(),
      ...spends.filter((r) => !isMisc(r)).map((r) => r.trade),
      ...notes.filter((n) => n.plan != null).map((n) => n.trade),
    ]);
    const trades = [...tradeNames].sort(tradeSort).map((t) => {
      const mine = spends.filter((r) => !isMisc(r) && r.trade === t);
      const u = mine.filter((r) => r.status !== 'REQUESTED');
      const tSpent = sum(u);
      const tPaid = sum(u.filter((r) => r.status === 'PAID'));
      const e = estimateTrade(t);
      const n = noteBy.get(t);
      const planSet = n?.plan != null;
      const plan = planSet ? sup(n.plan!) : sup(vatIn(planBy.get(t) ?? 0));
      const diff = e - tSpent;
      return {
        trade: t,
        estimate: e,
        plan,
        planSet,
        spent: tSpent,
        paid: tPaid,
        unpaid: tSpent - tPaid,
        requested: sum(mine.filter((r) => r.status === 'REQUESTED')),
        count: u.length,
        diff,
        diffPct: e ? Math.round((diff / e) * 100) : null,
        planPct: pct(tSpent, plan),
        over: e > 0 ? Math.max(0, tSpent - e) : 0,
        note:
          n && (n.text || n.tags.length)
            ? {
                text: n.text ?? '',
                tags: n.tags,
                at: n.at.toISOString(),
                byName: '',
                by: n.by,
              }
            : null,
        guide: 0,
      };
    });
    const misc = used.filter(isMisc);
    const overs = trades.filter((t) => t.over > 0);
    const sales = vatPart(hasContract ? s.contractAmount : estimate).vat;
    const purchase = used.reduce(
      (a, r) => a + vatPart(r.amount, r.vatType).vat,
      0,
    );
    const supplySpent =
      used.reduce((a, r) => a + vatPart(r.amount, r.vatType).supply, 0) + labor;
    const costPlan =
      trades.reduce((a, t) => a + Math.max(t.plan, t.spent + t.requested), 0) +
      sum(misc) +
      labor;
    return {
      id: s.id,
      name: s.name,
      status: s.status,
      state: projectState(s.status),
      colorKey: s.colorKey,
      manager: s.manager,
      startDate: s.startDate ? iso(s.startDate) : null,
      contractDate: s.contractDate ? iso(s.contractDate) : null,
      doneDate: s.completedOn
        ? iso(s.completedOn)
        : s.endDate
          ? iso(s.endDate)
          : null,
      basis: hasContract
        ? ('contract' as const)
        : ((est?.basis as 'estimate' | 'draft' | undefined) ?? 'none'),
      estimateVersion: est?.version ?? null,
      contract,
      hasContract,
      estimate,
      budget,
      spent,
      paidOut,
      unpaid: spent - paidOut,
      requested,
      left: budget - spent,
      progress: pct(spent, budget),
      received,
      receivable,
      receivedPct: pct(received, contract),
      overdueRounds: rounds.filter((r) => r.state === 'OVERDUE').length,
      overCount: overs.length,
      overSum: overs.reduce((a, t) => a + t.over, 0),
      expenseCount: used.length,
      misc: { spent: sum(misc), count: misc.length },
      labor,
      vat: {
        sales,
        purchase,
        rest: sales - purchase,
        cashDiff: (hasContract ? s.contractAmount : estimate) - spent,
        supplyDiff:
          vatPart(hasContract ? s.contractAmount : estimate).supply -
          supplySpent,
      },
      rounds,
      trades,
      forecast: budget
        ? {
            cost: costPlan,
            profit: budget - costPlan,
            margin: margin(budget - costPlan, budget),
          }
        : null,
    };
  }

  private async sites(where: Prisma.ProjectWhereInput) {
    return this.prisma.project.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ['QUOTING', 'ON_HOLD'] },
        ...where,
      },
      orderBy: { createdAt: 'desc' },
      select: siteSelect,
    });
  }

  private async notes(
    projectIds: string[],
  ): Promise<(Note & { projectId: string })[]> {
    return projectIds.length
      ? this.prisma.spendSettleNote.findMany({
          where: { projectId: { in: projectIds } },
        })
      : [];
  }

  /* ───────── 현장 하나 ───────── */

  async site(u: AuthUser, id: string, q: Record<string, string | undefined>) {
    const w = await this.needSettle(u);
    const [s] = await this.sites({ id });
    if (!s) {
      const any = await this.prisma.project.findFirst({
        where: { id, deletedAt: null },
        select: { id: true },
      });
      if (!any) throw new NotFoundException('현장을 찾지 못했어요.');
      // 견적중 · 상담중 현장도 상세는 연다
      const [x] = await this.prisma.project.findMany({
        where: { id },
        select: siteSelect,
      });
      return this.siteOut(u, w, x, q);
    }
    return this.siteOut(u, w, s, q);
  }

  private async siteOut(
    u: AuthUser,
    w: Who,
    s: Site,
    q: Record<string, string | undefined>,
  ) {
    const [ests, spends, notes] = await Promise.all([
      this.estimates([s]),
      this.store.load({ projectId: s.id }),
      this.notes([s.id]),
    ]);
    const vis = spends.filter((r) => this.store.visible(u, w, r));
    const c = this.core(
      s,
      ests.get(s.id),
      vis,
      notes,
      q.vat === 'supply',
      kstToday(),
    );
    // 다른 현장에서 같은 공정에 남긴 메모 수 (견적 참고)
    const guide = await this.prisma.spendSettleNote.groupBy({
      by: ['trade'],
      where: {
        projectId: { not: s.id },
        trade: { in: c.trades.map((t) => t.trade) },
        text: { not: null },
      },
      _count: { _all: true },
    });
    const g = new Map(guide.map((x) => [x.trade, x._count._all]));
    const names = await this.store.names(
      c.trades.map((t) => t.note?.by ?? null),
    );
    return {
      ...c,
      trades: c.trades.map((t) => ({
        ...t,
        guide: g.get(t.trade) ?? 0,
        note: t.note
          ? {
              text: t.note.text,
              tags: t.note.tags,
              at: t.note.at,
              byName: t.note.by ? (names[t.note.by] ?? '') : '',
            }
          : null,
      })),
      forecast: w.pnl ? c.forecast : null,
    };
  }

  async setPlan(u: AuthUser, projectId: string, d: SettlePlanDto) {
    await this.needSettleWrite(u, projectId);
    const plan = d.amount ?? null;
    await this.prisma.spendSettleNote.upsert({
      where: { projectId_trade: { projectId, trade: d.trade } },
      create: { projectId, trade: d.trade, plan, by: u.id },
      update: { plan, by: u.id, at: new Date() },
    });
    await this.audit.log({
      actor: u,
      action: 'spend.settle.plan',
      target: 'Project',
      targetId: projectId,
      diff: { trade: d.trade, plan },
    });
    return { ok: true };
  }

  async setNote(u: AuthUser, projectId: string, d: SettleNoteDto) {
    await this.needSettleWrite(u, projectId);
    const text = d.text?.trim() || null;
    const tags = d.tags ?? [];
    await this.prisma.spendSettleNote.upsert({
      where: { projectId_trade: { projectId, trade: d.trade } },
      create: { projectId, trade: d.trade, text, tags, by: u.id },
      update: { text, tags, by: u.id, at: new Date() },
    });
    await this.audit.log({
      actor: u,
      action: 'spend.settle.note',
      target: 'Project',
      targetId: projectId,
      diff: { trade: d.trade, text, tags },
    });
    return { ok: true };
  }

  private async needSettleWrite(u: AuthUser, projectId: string) {
    const w = await this.needSettle(u);
    if (!w.write)
      throw new ForbiddenException('지출 관리 수정 권한이 있어야 적어요.');
    const p = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
  }

  /* ───────── 현장 정산 목록 ───────── */

  async settle(u: AuthUser, q: Record<string, string | undefined>) {
    const w = await this.needSettle(u);
    const today = kstToday();
    const sv = q.vat === 'supply';
    const all = await this.sites({});
    const dateOf = (s: Site) =>
      q.basis === 'contract'
        ? s.contractDate
        : q.basis === 'done'
          ? (s.completedOn ?? s.endDate)
          : s.startDate;
    const sites =
      q.from || q.to
        ? all.filter((s) => {
            const d = dateOf(s);
            return inRange(d ? iso(d) : null, q.from, q.to);
          })
        : all;
    const ids = sites.map((s) => s.id);
    const [ests, spends, notes] = await Promise.all([
      this.estimates(sites),
      ids.length
        ? this.store.load({ projectIds: ids })
        : Promise.resolve([] as Rec[]),
      this.notes(ids),
    ]);
    const vis = spends.filter((r) => this.store.visible(u, w, r));
    const cores = sites.map((s) =>
      this.core(
        s,
        ests.get(s.id),
        vis.filter((r) => r.projectId === s.id),
        notes.filter((n) => n.projectId === s.id),
        sv,
        today,
      ),
    );
    const rows = cores.map(
      ({ trades: _t, rounds: _r, vat: _v, forecast: _f, misc: _m, ...r }) => r,
    );
    const sum = (k: 'contract' | 'spent' | 'left' | 'overSum' | 'receivable') =>
      rows.reduce((a, r) => a + r[k], 0);
    const counts = { IN_PROGRESS: 0, COMPLETED: 0, PLANNED: 0 };
    for (const r of rows) {
      const g = STATE_GROUP(r.status);
      if (g in counts) counts[g as keyof typeof counts]++;
    }
    const doneCores = cores.filter((c) => c.state === 'COMPLETED');
    let done = null as null | {
      count: number;
      contract: number;
      spent: number;
      profit: number;
      margin: number | null;
      managers: {
        name: string;
        count: number;
        contract: number;
        spent: number;
        profit: number;
        margin: number | null;
        sites: { id: string; name: string; contract: number; spent: number }[];
      }[];
      excluded: { id: string; name: string; why: string }[];
    };
    if (w.pnl) {
      const ok = doneCores.filter((c) => c.hasContract);
      const by = new Map<string, typeof ok>();
      for (const c of ok) {
        const k = c.manager?.name ?? '담당자 없음';
        by.set(k, [...(by.get(k) ?? []), c]);
      }
      const tot = (l: typeof ok) => {
        const contract = l.reduce((a, c) => a + c.contract, 0);
        const spent = l.reduce((a, c) => a + c.spent, 0);
        return {
          count: l.length,
          contract,
          spent,
          profit: contract - spent,
          margin: margin(contract - spent, contract),
        };
      };
      done = {
        ...tot(ok),
        managers: [...by.entries()].map(([name, l]) => ({
          name,
          ...tot(l),
          sites: l.map((c) => ({
            id: c.id,
            name: c.name,
            contract: c.contract,
            spent: c.spent,
          })),
        })),
        excluded: doneCores
          .filter((c) => !c.hasContract)
          .map((c) => ({ id: c.id, name: c.name, why: '계약 금액이 없어요' })),
      };
    }
    // 공정별 통계: 완료 현장의 견적 대비 실지출 (최근 6개월 · 12개월 · 전체)
    const stat = (months: number | null) => {
      const since =
        months == null
          ? null
          : new Date(Date.now() - months * 30.4 * 86_400_000)
              .toISOString()
              .slice(0, 10);
      const pool = doneCores.filter(
        (c) => since == null || (c.doneDate ?? '') >= since,
      );
      const by = new Map<
        string,
        {
          trade: string;
          estimate: number;
          spent: number;
          sites: number;
          over: { id: string; name: string; spent: number; estimate: number }[];
        }
      >();
      for (const c of pool)
        for (const t of c.trades) {
          const g = by.get(t.trade) ?? {
            trade: t.trade,
            estimate: 0,
            spent: 0,
            sites: 0,
            over: [],
          };
          g.estimate += t.estimate;
          g.spent += t.spent;
          g.sites++;
          if (t.over > 0)
            g.over.push({
              id: c.id,
              name: c.name,
              spent: t.spent,
              estimate: t.estimate,
            });
          by.set(t.trade, g);
        }
      return [...by.values()]
        .sort((a, b) => tradeSort(a.trade, b.trade))
        .map((g) => ({
          ...g,
          pct: g.estimate
            ? Math.round(((g.spent - g.estimate) / g.estimate) * 100)
            : 0,
        }));
    };
    return {
      today,
      rows,
      counts,
      summary: {
        sites: rows.length,
        contract: sum('contract'),
        spent: sum('spent'),
        left: sum('left'),
        overSites: rows.filter((r) => r.overCount > 0).length,
        overSum: sum('overSum'),
        receivable: sum('receivable'),
        overdueSites: rows.filter((r) => r.overdueRounds > 0).length,
        noContract: rows.filter((r) => !r.hasContract).length,
      },
      done,
      tradeStats: { m6: stat(6), m12: stat(12), all: stat(null) },
    };
  }

  /* ───────── 손익 보고 ───────── */

  async ledger(u: AuthUser, q: Record<string, string | undefined>) {
    if (!(await this.store.who(u)).boss)
      throw new ForbiddenException('손익 보고는 대표 · 총괄만 볼 수 있어요.');
    const w = await this.store.who(u);
    const today = kstToday();
    const sv = q.vat === 'supply';
    const { from, to } = q;
    const byDone = q.basis === 'done';
    const projects = await this.prisma.project.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        status: true,
        contractAmount: true,
        contractDate: true,
        completedOn: true,
        endDate: true,
        milestones: {
          select: {
            id: true,
            label: true,
            amount: true,
            dueDate: true,
            payments: { select: { amount: true } },
          },
        },
        payDays: {
          select: {
            date: true,
            units: true,
            rate: true,
            worker: { select: { name: true } },
          },
        },
      },
    });
    const doneOf = (p: (typeof projects)[number]) => {
      const d = p.completedOn ?? p.endDate;
      return d ? iso(d) : null;
    };
    // 준공일 기준이면 그 기간에 끝난 현장의 돈만 본다
    const inProj = (pid: string | null) => {
      if (!byDone || !(from || to)) return true;
      if (!pid) return false;
      const p = projects.find((x) => x.id === pid);
      return !!p && inRange(doneOf(p), from, to);
    };
    const inDate = (d: string | null) =>
      byDone || inRange(d, from, to) || !(from || to);
    const recs = (await this.store.load())
      .filter((r) => this.store.visible(u, w, r))
      .filter((r) => r.status !== 'REQUESTED')
      .filter((r) => (byDone ? inProj(r.projectId) : inDate(r.date)));
    const pays = await this.prisma.payment.findMany({
      where: { project: { deletedAt: null } },
      orderBy: { paidAt: 'asc' },
      include: {
        milestone: { select: { label: true } },
        project: { select: { name: true } },
      },
    });
    const receipts = pays
      .filter((p) => (byDone ? inProj(p.projectId) : inDate(iso(p.paidAt))))
      .map((p) => ({
        id: p.id,
        date: iso(p.paidAt),
        month: iso(p.paidAt).slice(0, 7),
        amount: supplyOf(sv, p.amount),
        method: p.method,
        evidence: p.evidence,
        projectId: p.projectId,
        project: p.project.name,
        label: p.milestone?.label ?? p.memo ?? '입금',
      }));
    const others = (
      await this.prisma.spendIncome.findMany({ orderBy: { date: 'asc' } })
    ).filter((o) => !byDone && inDate(iso(o.date)));
    const otherNames = await this.store.names(others.map((o) => o.by));
    const otherAmt = (o: (typeof others)[number]) =>
      supplyOf(sv && o.vat === '포함', o.amount);
    const kinds = await this.store.vendorKinds();
    const book = recs
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => ({
        id: r.id,
        date: r.date,
        month: r.date.slice(0, 7),
        kind: r.kind,
        trade: r.trade,
        item: r.item,
        amount: supplyOf(sv, r.amount, r.vatType),
        vat: vatPart(r.amount, r.vatType).vat,
        vatType: r.vatType ?? '포함',
        paid: r.status === 'PAID',
        method: r.method,
        office: r.office,
        project: r.project?.name ?? '사무실',
        payee: r.vendorName ?? r.payeeName ?? '',
        payeeKind: r.vendorId ? (kinds[r.vendorId] ?? 'PARTNER') : null,
        payeeKey: r.vendorId ?? (r.payeeName ? `n:${r.payeeName}` : ''),
        deduct: r.deduct,
        gross: Math.abs(r.amount),
        tax: r.tax ?? 0,
        net: r.net ?? Math.abs(r.amount),
      }));
    const labor = projects.flatMap((p) =>
      p.payDays
        .filter((d) => (byDone ? inProj(p.id) : inDate(iso(d.date))))
        .map((d) => ({
          project: p.name,
          worker: d.worker.name,
          month: iso(d.date).slice(0, 7),
          year: iso(d.date).slice(0, 4),
          days: d.units,
          pay: Math.round(d.units * d.rate),
        })),
    );
    const attendance = [
      ...labor
        .reduce((m, x) => {
          const k = `${x.project}|${x.worker}`;
          const g = m.get(k) ?? {
            project: x.project,
            worker: x.worker,
            days: 0,
            pay: 0,
          };
          g.days += x.days;
          g.pay += x.pay;
          return m.set(k, g);
        }, new Map<string, { project: string; worker: string; days: number; pay: number }>())
        .values(),
    ];
    const laborSum = labor.reduce((a, x) => a + x.pay, 0);
    const salesProjects = projects.filter((p) =>
      byDone
        ? inProj(p.id)
        : inDate(p.contractDate ? iso(p.contractDate) : null),
    );
    const rounds = projects.flatMap((p) =>
      p.milestones.map((m) => {
        const left = m.amount - m.payments.reduce((a, x) => a + x.amount, 0);
        const due = m.dueDate ? iso(m.dueDate) : null;
        return {
          id: m.id,
          projectId: p.id,
          project: p.name,
          label: m.label,
          due,
          remaining: left,
        };
      }),
    );
    const open = rounds.filter((r) => r.remaining > 0);
    const receivable = open.reduce((a, r) => a + supplyOf(sv, r.remaining), 0);
    const sumB = (l: typeof book) => l.reduce((a, r) => a + r.amount, 0);
    const spend = sumB(book) + laborSum;
    const received = receipts.reduce((a, r) => a + r.amount, 0);
    const otherIn = others
      .filter((o) => o.received)
      .reduce((a, o) => a + otherAmt(o), 0);
    const unpaid = book.filter((r) => !r.paid);
    const sales = salesProjects.reduce(
      (a, p) => a + supplyOf(sv, p.contractAmount),
      0,
    );
    // 월별
    const months = [
      ...new Set([
        ...book.map((r) => r.month),
        ...receipts.map((r) => r.month),
        ...labor.map((x) => x.month),
        ...others.filter((o) => o.received).map((o) => iso(o.date).slice(0, 7)),
      ]),
    ]
      .sort()
      .map((month) => {
        const b = book.filter((r) => r.month === month);
        const recv = receipts
          .filter((r) => r.month === month)
          .reduce((a, r) => a + r.amount, 0);
        const oth = others
          .filter((o) => o.received && iso(o.date).slice(0, 7) === month)
          .reduce((a, o) => a + otherAmt(o), 0);
        const lab = labor
          .filter((x) => x.month === month)
          .reduce((a, x) => a + x.pay, 0);
        const total = sumB(b) + lab;
        return {
          month,
          received: recv,
          receivable: open
            .filter((r) => r.due?.slice(0, 7) === month)
            .reduce((a, r) => a + supplyOf(sv, r.remaining), 0),
          other: oth,
          count: b.length,
          site: sumB(b.filter((r) => !r.office)) + lab,
          office: sumB(b.filter((r) => r.office)),
          total,
          material: sumB(b.filter((r) => r.kind === '자재')),
          labor: sumB(b.filter((r) => r.kind === '인건')) + lab,
          outsource: sumB(b.filter((r) => r.kind === '외주')),
          vat: b.reduce((a, r) => a + r.vat, 0),
          diff: recv + oth - total,
          unpaid: sumB(b.filter((r) => !r.paid)),
        };
      });
    const mix = (key: (r: (typeof book)[number]) => string) => {
      const m = new Map<string, number>();
      for (const r of book) m.set(key(r), (m.get(key(r)) ?? 0) + r.amount);
      return [...m.entries()]
        .map(([k, amount]) => ({ key: k, amount }))
        .sort((a, b) => b.amount - a.amount);
    };
    const kindsMix = mix((r) => r.kind);
    if (laborSum) kindsMix.push({ key: '출근부', amount: laborSum });
    const vendors = [
      ...book
        .filter((r) => r.payeeKey)
        .reduce((m, r) => {
          const g = m.get(r.payeeKey) ?? {
            key: r.payeeKey,
            name: r.payee,
            kind: r.payeeKind,
            count: 0,
            total: 0,
            vat: 0,
            paid: 0,
            unpaid: 0,
          };
          g.count++;
          g.total += r.amount;
          g.vat += r.vat;
          if (r.paid) g.paid += r.amount;
          else g.unpaid += r.amount;
          return m.set(r.payeeKey, g);
        }, new Map<string, { key: string; name: string; kind: string | null; count: number; total: number; vat: number; paid: number; unpaid: number }>())
        .values(),
    ].sort((a, b) => b.total - a.total);
    const hold = (type: string) => [
      ...book
        .filter((r) => r.kind === '인건' && r.deduct === type)
        .reduce((m, r) => {
          const g = m.get(r.payee) ?? {
            name: r.payee || '이름 없음',
            count: 0,
            gross: 0,
            tax: 0,
            net: 0,
          };
          g.count++;
          g.gross += r.gross;
          g.tax += r.tax;
          g.net += r.net;
          return m.set(r.payee, g);
        }, new Map<string, { name: string; count: number; gross: number; tax: number; net: number }>())
        .values(),
    ];
    const vatSales =
      receipts.reduce((a, r) => a + vatPart(r.amount).vat, 0) +
      others
        .filter((o) => o.received && o.vat === '포함')
        .reduce((a, o) => a + vatPart(o.amount).vat, 0);
    const vatPurchase = book.reduce((a, r) => a + r.vat, 0);
    const years = [...new Set(months.map((m) => m.month.slice(0, 4)))].map(
      (year) => {
        const l = months.filter((m) => m.month.startsWith(year));
        const received = l.reduce((a, m) => a + m.received, 0);
        const other = l.reduce((a, m) => a + m.other, 0);
        const spend = l.reduce((a, m) => a + m.total, 0);
        return { year, received, other, spend, diff: received + other - spend };
      },
    );
    const spentBy = new Map<string, number>();
    for (const r of recs)
      if (r.projectId)
        spentBy.set(
          r.projectId,
          (spentBy.get(r.projectId) ?? 0) + supplyOf(sv, r.amount, r.vatType),
        );
    const doneSites = projects
      .filter(
        (p) =>
          ['COMPLETED', 'AFTER_SERVICE'].includes(p.status) &&
          (!(from || to) || inRange(doneOf(p), from, to)),
      )
      .map((p) => {
        const contract = supplyOf(sv, p.contractAmount);
        const spent =
          (spentBy.get(p.id) ?? 0) +
          p.payDays.reduce((a, d) => a + Math.round(d.units * d.rate), 0);
        return {
          id: p.id,
          name: p.name,
          done: doneOf(p),
          contract,
          spent,
          profit: contract - spent,
          margin: margin(contract - spent, contract),
        };
      });
    return {
      today,
      cards: {
        basis: byDone ? 'done' : 'cash',
        sales,
        received,
        receivable,
        other: otherIn,
        spend,
        spendCount: book.length,
        diff: received + otherIn - spend,
        unpaid: sumB(unpaid),
        unpaidCount: unpaid.length,
        unpaidVendors: new Set(unpaid.map((r) => r.payeeKey || r.payee)).size,
        profit: sales - spend,
      },
      months,
      kinds: kindsMix,
      vatMix: mix((r) => r.vatType),
      overdue: open
        .filter((r) => r.due && r.due < today)
        .map((r) => ({
          id: r.id,
          projectId: r.projectId,
          project: r.project,
          label: r.label,
          due: r.due!,
          remaining: supplyOf(sv, r.remaining),
          late: daysBetween(r.due!, today),
        })),
      noDue: open.filter((r) => !r.due).length,
      vendors,
      vat: {
        sales: vatSales,
        purchase: vatPurchase,
        due: vatSales - vatPurchase,
      },
      book: book.map(({ gross: _g, tax: _t, net: _n, deduct: _d, ...r }) => r),
      receipts,
      otherIncomes: others.map((o) => ({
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
        byName: o.by ? (otherNames[o.by] ?? null) : null,
        createdAt: o.createdAt.toISOString(),
      })),
      hold33: hold('tax33'),
      hold09: hold('employ09'),
      attendance,
      years,
      doneSites,
    };
  }
}
