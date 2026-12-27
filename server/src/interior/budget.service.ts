import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ESTIMATE_VAT_RATE, TRADES } from '@the-besir/shared';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const OTHER = '기타·관리';
const WARN = 0.9;
export type BudgetLevel = 'OK' | 'WARN' | 'OVER' | 'NOBUDGET';

export interface BudgetLine {
  key: string;
  label: string;
  /** 견적 원가 × 1.1 (변경 공사 원가는 기타·관리에) */
  planned: number;
  /** 발주 완료 이후 지출 */
  spent: number;
  /** 발주 요청까지 포함한 지출 (경고 기준) */
  committed: number;
  pct: number | null;
  level: BudgetLevel;
}
export interface BudgetInput {
  items: { trade: string; qty: number; cost: number }[];
  changes: { cost: number }[];
  expenses: { trade: string; amount: number; status: string }[];
  labor: number;
}

const levelOf = (planned: number, used: number): BudgetLevel =>
  planned > 0
    ? used >= planned
      ? 'OVER'
      : used >= planned * WARN
        ? 'WARN'
        : 'OK'
    : used > 0
      ? 'NOBUDGET'
      : 'OK';

/** 공종별 예산 소진 (순수 함수). 견적에 원가가 하나도 없으면 plan=false 로 경고하지 않는다 */
export function buildBudget(x: BudgetInput) {
  const key = (t: string) =>
    (TRADES as readonly string[]).includes(t) ? t : OTHER;
  const vat = (v: number) => Math.round(v * (1 + ESTIMATE_VAT_RATE));
  const plan = x.items.some((i) => i.cost > 0 && i.qty > 0);
  const planned = new Map<string, number>();
  for (const i of x.items)
    planned.set(
      key(i.trade),
      (planned.get(key(i.trade)) ?? 0) + i.qty * i.cost,
    );
  const change = x.changes.reduce((a, c) => a + Math.max(0, c.cost), 0);
  if (change) planned.set(OTHER, (planned.get(OTHER) ?? 0) + change);
  const spent = new Map<string, number>();
  const committed = new Map<string, number>();
  for (const e of x.expenses) {
    const k = key(e.trade);
    committed.set(k, (committed.get(k) ?? 0) + e.amount);
    if (e.status !== 'REQUESTED') spent.set(k, (spent.get(k) ?? 0) + e.amount);
  }
  const lines: BudgetLine[] = [];
  for (const t of TRADES) {
    const p = vat(planned.get(t) ?? 0);
    const c = committed.get(t) ?? 0;
    if (!p && !c) continue;
    lines.push({
      key: t,
      label: t,
      planned: p,
      spent: spent.get(t) ?? 0,
      committed: c,
      pct: p ? Math.round((c / p) * 100) : null,
      level: plan ? levelOf(p, c) : 'OK',
    });
  }
  const tp = lines.reduce((a, l) => a + l.planned, 0);
  const tc = lines.reduce((a, l) => a + l.committed, 0) + x.labor;
  const total: BudgetLine = {
    key: 'total',
    label: '전체 (인건비 포함)',
    planned: tp,
    spent: lines.reduce((a, l) => a + l.spent, 0) + x.labor,
    committed: tc,
    pct: tp ? Math.round((tc / tp) * 100) : null,
    level: plan ? levelOf(tp, tc) : 'OK',
  };
  return { plan, lines, total, labor: x.labor };
}

const man = (v: number) =>
  v >= 10000 ? `${Math.round(v / 10000).toLocaleString('ko-KR')}만` : `${v}원`;

/** 알림 한 줄: "목공 92% (276만/300만)" · "타일 예산 없음 (12만)" */
export function alertLine(l: BudgetLine) {
  const name = l.key === 'total' ? '전체' : l.label;
  if (l.level === 'NOBUDGET')
    return `${name} 견적에 없는 지출 ${man(l.committed)}`;
  return `${name} ${l.level === 'OVER' ? '초과 ' : ''}${l.pct}% (${man(l.committed)}/${man(l.planned)})`;
}

/**
 * 현장 원가 실시간 경고 (원가 열람 권한). 공종별 · 전체 예산(견적 원가 × 1.1, 변경 공사 원가 포함) 대비 지출(발주 요청 포함)을 본다.
 * - 지출 · 발주가 바뀔 때마다 check(): 90% · 100% 를 처음 넘거나 견적에 없는 공종에 돈이 나가면 알림
 * - 같은 단계는 한 번만, 지출이 줄어 아래로 내려가면 기록을 지워 다시 넘을 때 또 알린다
 * - 알림 받는 사람: 원가를 볼 수 있는 대표 · 수금 · 손익 메뉴 사람, 현장 담당(원가 권한이 있을 때)
 */
@Injectable()
export class BudgetService {
  private readonly log = new Logger(BudgetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  private async compute(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        status: true,
        managerId: true,
        estimate: {
          select: { items: { select: { trade: true, qty: true, cost: true } } },
        },
        changeOrders: { where: { status: 'APPROVED' }, select: { cost: true } },
        expenses: { select: { trade: true, amount: true, status: true } },
        payDays: { select: { units: true, rate: true } },
      },
    });
    if (!p) return null;
    const b = buildBudget({
      items: p.estimate?.items ?? [],
      changes: p.changeOrders,
      expenses: p.expenses,
      labor: p.payDays.reduce((a, d) => a + Math.round(d.units * d.rate), 0),
    });
    return { p, b };
  }

  async get(u: AuthUser, projectId: string) {
    if (!u.canSeeCost)
      throw new ForbiddenException('예산은 원가 열람 권한이 있어야 봐요.');
    const r = await this.compute(projectId);
    if (!r) throw new NotFoundException('현장을 찾지 못했어요.');
    const alerts = await this.prisma.budgetAlert.findMany({
      where: { projectId },
      orderBy: { at: 'desc' },
    });
    return { ...r.b, alerts };
  }

  /** 예산 경고가 있는 현장 (A/S 단계 빼고) */
  async overview(u: AuthUser) {
    if (!u.canSeeCost)
      throw new ForbiddenException('예산은 원가 열람 권한이 있어야 봐요.');
    const ps = await this.prisma.project.findMany({
      where: { deletedAt: null, status: { not: 'AFTER_SERVICE' } },
      select: { id: true },
    });
    const out: {
      id: string;
      name: string;
      status: string;
      total: BudgetLine;
      lines: BudgetLine[];
    }[] = [];
    for (const { id } of ps) {
      const r = await this.compute(id);
      if (!r || !r.b.plan) continue;
      const bad = r.b.lines.filter((l) => l.level !== 'OK');
      if (!bad.length && r.b.total.level === 'OK') continue;
      out.push({
        id,
        name: r.p.name,
        status: r.p.status,
        total: r.b.total,
        lines: bad,
      });
    }
    const rank = (l: BudgetLevel) =>
      l === 'OVER' ? 0 : l === 'NOBUDGET' ? 1 : l === 'WARN' ? 2 : 3;
    return out.sort(
      (a, b) =>
        Math.min(...a.lines.map((l) => rank(l.level)), rank(a.total.level)) -
          Math.min(...b.lines.map((l) => rank(l.level)), rank(b.total.level)) ||
        (b.total.pct ?? 0) - (a.total.pct ?? 0),
    );
  }

  /** 지출이 바뀐 뒤 부른다. 실패해도 지출 저장은 막지 않는다 */
  async check(projectId: string) {
    try {
      return await this.run(projectId);
    } catch (e) {
      this.log.warn(`budget check ${projectId}: ${(e as Error).message}`);
      return null;
    }
  }

  private async run(projectId: string) {
    const r = await this.compute(projectId);
    if (!r || !r.b.plan) return { sent: 0, lines: [] as string[] };
    const all = [...r.b.lines, r.b.total];
    const have = await this.prisma.budgetAlert.findMany({
      where: { projectId },
    });
    const fresh: BudgetLine[] = [];
    const keep = new Set<string>();
    for (const l of all) {
      // OVER 면 WARN 도 넘은 것 (OVER 로 바로 뛰면 WARN 은 따로 알리지 않는다)
      const levels =
        l.level === 'OVER'
          ? ['WARN', 'OVER']
          : l.level === 'OK'
            ? []
            : [l.level];
      for (const lv of levels) keep.add(`${l.key}|${lv}`);
      if (l.level === 'OK') continue;
      if (have.some((h) => h.key === l.key && h.level === l.level)) continue;
      fresh.push(l);
    }
    const stale = have.filter((h) => !keep.has(`${h.key}|${h.level}`));
    if (stale.length)
      await this.prisma.budgetAlert.deleteMany({
        where: { id: { in: stale.map((s) => s.id) } },
      });
    if (!fresh.length) return { sent: 0, lines: [] as string[] };
    for (const l of fresh) {
      const levels = l.level === 'OVER' ? ['WARN', 'OVER'] : [l.level];
      for (const level of levels)
        await this.prisma.budgetAlert.upsert({
          where: { projectId_key_level: { projectId, key: l.key, level } },
          create: {
            projectId,
            key: l.key,
            level,
            pct: l.pct,
            amount: l.committed,
            planned: l.planned,
          },
          update: {
            pct: l.pct,
            amount: l.committed,
            planned: l.planned,
            at: new Date(),
          },
        });
    }
    const to = await this.people(r.p.managerId);
    const lines = fresh.map(alertLine);
    await this.notifications.notifyUsers(to, {
      kind: 'budget.alert',
      title: `원가 경고 · ${r.p.name}`,
      body: lines.join(' · ').slice(0, 300),
      link: `/proj/${projectId}?tab=exp`,
    });
    return { sent: to.length, lines };
  }

  private async people(managerId: string | null) {
    const rows = await this.prisma.user.findMany({
      where: {
        active: true,
        OR: [
          { kind: 'ADMIN' },
          {
            canSeeCost: true,
            OR: [
              {
                permissions: { some: { menu: 'fin', access: { not: 'NONE' } } },
              },
              ...(managerId ? [{ id: managerId }] : []),
            ],
          },
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
