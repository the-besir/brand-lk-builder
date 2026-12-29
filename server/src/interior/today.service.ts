import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { ExpensesService, include as expenseInclude } from './expenses.service';
import { PunchService, include as punchInclude } from './punch.service';
import { VendorReviewService } from './vendor-review.service';
import { InspectionService } from './inspection.service';
import { regionOf } from '../work/home/home.logic';
import { knownPlace } from '../weather/weather-lib';
import { WeatherService } from '../weather/weather.service';

const ACTIVE = ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] as const;
const DAY = 86_400_000;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: string) => new Date(`${v}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (v: string, n: number) =>
  new Date(Date.parse(`${v}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export type TaskState = 'late' | 'today' | 'tomorrow';

/** 공정이 오늘 화면에 어떻게 보이는지: 끝날 날 지났는데 안 끝남 · 오늘 하는 중 · 내일 시작. 아니면 null */
export function taskState(
  t: { startDate: string; endDate: string; done: boolean },
  today: string,
): TaskState | null {
  if (t.done) return null;
  if (t.endDate < today) return 'late';
  if (t.startDate <= today) return 'today';
  if (t.startDate === addDays(today, 1)) return 'tomorrow';
  return null;
}

/** 손볼 곳: 기한 지남 · 오늘 · 내일만 오늘 화면에 (기한 없는 건 현장 탭에서) */
export function punchDue(
  p: { status: string; dueDate: string | null },
  today: string,
): TaskState | null {
  if (p.status !== 'OPEN' || !p.dueDate) return null;
  if (p.dueDate < today) return 'late';
  if (p.dueDate === today) return 'today';
  if (p.dueDate === addDays(today, 1)) return 'tomorrow';
  return null;
}

/** 공사가 돌아가는 현장인지 (일지를 써야 하는 날) */
export const working = (
  p: { status: string; startDate: string | null },
  today: string,
) =>
  p.status === 'STARTED' ||
  p.status === 'IN_PROGRESS' ||
  (!!p.startDate && p.startDate <= today);

/**
 * 오늘 해야 할 일 수. 내일 것은 미리 보기라 세지 않는다.
 * 공정(늦음 · 오늘) + 일지 안 씀 + 입고 기다림(필요일 오늘까지 · 필요일 없음) + 손볼 곳(늦음 · 오늘) + 업체 평가 + 품질 점검 안 끝낸 공정
 */
export function todoCount(
  c: {
    tasks: { state: TaskState }[];
    logNeeded: boolean;
    receipts: { needBy: string | null }[] | null;
    punch: { due: TaskState }[];
    reviews: unknown[] | null;
    checks?: unknown[];
  },
  today: string,
) {
  return (
    c.tasks.filter((t) => t.state !== 'tomorrow').length +
    (c.logNeeded ? 1 : 0) +
    (c.receipts ?? []).filter((e) => !e.needBy || e.needBy <= today).length +
    c.punch.filter((p) => p.due !== 'tomorrow').length +
    (c.reviews?.length ?? 0) +
    (c.checks?.length ?? 0)
  );
}

/**
 * 오늘 현장 (현장 담당이 휴대폰으로 보는 하루 화면). 현장 메뉴 READ 이상.
 * - 범위: 내 현장(담당) · 전체. 안 주면 담당 현장이 있으면 내 현장, 없으면 전체
 * - 입고 기다림은 발주 · 지출 메뉴 권한, 업체 평가는 현장 · 협력업체 권한, A/S 방문은 A/S 권한이 있을 때만
 * - 처리(일지 · 공정 끝남 · 입고 확인 · 손볼 곳 처리 · 평가)는 각 기능의 기존 주소로 하고, 거기서 쓰기 권한을 본다
 */
@Injectable()
export class TodayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly expenses: ExpensesService,
    private readonly punches: PunchService,
    private readonly reviews: VendorReviewService,
    private readonly inspections: InspectionService,
    private readonly weather: WeatherService,
  ) {}

  async get(u: AuthUser, scopeIn?: string) {
    const lvl = (m: string) => u.access[m] ?? 'NONE';
    if (lvl('proj') === 'NONE')
      throw new ForbiddenException('현장 메뉴 권한이 필요해요.');
    const today = kstToday();
    const tomorrow = addDays(today, 1);
    const mineCount = await this.prisma.project.count({
      where: { deletedAt: null, status: { in: [...ACTIVE] }, managerId: u.id },
    });
    const scope =
      scopeIn === 'mine' || scopeIn === 'all'
        ? scopeIn
        : mineCount
          ? 'mine'
          : 'all';
    const projects = await this.prisma.project.findMany({
      where: {
        deletedAt: null,
        status: { in: [...ACTIVE] },
        ...(scope === 'mine' ? { managerId: u.id } : {}),
      },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
      take: 100,
      select: {
        id: true,
        name: true,
        address: true,
        status: true,
        startDate: true,
        endDate: true,
        managerId: true,
        manager: { select: { name: true } },
        tasks: {
          where: {
            done: false,
            startDate: { lte: day(tomorrow) },
          },
          orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
          select: {
            id: true,
            trade: true,
            name: true,
            startDate: true,
            endDate: true,
            done: true,
            vendor: true,
          },
        },
      },
    });
    const ids = projects.map((p) => p.id);
    const canExp = lvl('exp') !== 'NONE';
    const canAs = lvl('as') !== 'NONE';
    const [logs, photos, expenseRows, issues, punchRows, pending, asRows] =
      await Promise.all([
        this.prisma.siteLog.findMany({
          where: { projectId: { in: ids }, date: day(today) },
          orderBy: { createdAt: 'asc' },
          select: { id: true, projectId: true, by: true },
        }),
        this.prisma.sitePhoto.groupBy({
          by: ['projectId'],
          where: { projectId: { in: ids }, takenAt: day(today) },
          _count: { _all: true },
        }),
        this.prisma.expense.findMany({
          where: {
            projectId: { in: canExp ? ids : [] },
            status: 'ORDERED',
            OR: [{ needBy: null }, { needBy: { lte: day(tomorrow) } }],
          },
          include: expenseInclude,
          orderBy: [{ needBy: { sort: 'asc', nulls: 'last' } }],
          take: 300,
        }),
        this.prisma.expense.groupBy({
          by: ['projectId'],
          where: { projectId: { in: canExp ? ids : [] }, receiptIssue: true },
          _count: { _all: true },
        }),
        this.prisma.punchItem.findMany({
          where: { projectId: { in: ids }, status: 'OPEN' },
          include: punchInclude,
          orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { no: 'asc' }],
        }),
        this.reviews.pending(u).catch(() => null),
        this.prisma.asTicket.findMany({
          where: {
            status: canAs ? 'SCHEDULED' : { in: [] },
            visitAt: {
              gte: new Date(day(today).getTime() - 9 * 3600_000),
              lt: new Date(day(tomorrow).getTime() - 9 * 3600_000),
            },
            ...(scope === 'mine'
              ? {
                  OR: [{ assigneeId: u.id }, { project: { managerId: u.id } }],
                }
              : {}),
          },
          orderBy: { visitAt: 'asc' },
          take: 30,
          select: {
            id: true,
            no: true,
            title: true,
            trade: true,
            visitAt: true,
            project: { select: { id: true, name: true, address: true } },
            vendor: { select: { name: true } },
          },
        }),
      ]);
    // 입고 기다림: receipt 가 비어 있는 건만 (Json null 조건은 JS 에서)
    const waiting = await this.expenses.views(
      u,
      expenseRows.filter((e) => e.receipt == null),
    );
    const punchViews = await this.punches.views(
      punchRows.filter((p) =>
        punchDue({ ...p, dueDate: iso(p.dueDate) }, today),
      ),
    );
    const userIds = [
      ...new Set(logs.map((l) => l.by).filter((x): x is string => !!x)),
    ];
    const users = userIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : [];

    // 품질 점검: 끝냈거나 끝날 날이 된 공정 중 점검표를 안 끝낸 것
    const checkRows = await this.inspections.pendingFor(ids, today);
    const cards = projects.map((p) => {
      const startDate = iso(p.startDate);
      const tasks = p.tasks
        .map((t) => {
          const v = {
            ...t,
            startDate: iso(t.startDate)!,
            endDate: iso(t.endDate)!,
          };
          return { ...v, state: taskState(v, today) };
        })
        .filter((t): t is typeof t & { state: TaskState } => !!t.state);
      const myLogs = logs.filter((l) => l.projectId === p.id);
      const isWorking = working({ status: p.status, startDate }, today);
      const receipts = canExp
        ? waiting
            .filter((e) => e.projectId === p.id)
            .map((e) => ({ ...e, needBy: iso(e.needBy) }))
        : null;
      const punch = punchViews
        .filter((x) => x.projectId === p.id)
        .map((x) => ({ ...x, due: punchDue(x, today)! }));
      const reviews = pending
        ? pending.filter((r) => r.projectId === p.id)
        : null;
      const card = {
        id: p.id,
        name: p.name,
        address: p.address,
        status: p.status,
        startDate,
        endDate: iso(p.endDate),
        managerName: p.manager?.name ?? null,
        mine: p.managerId === u.id,
        working: isWorking,
        tasks,
        log: {
          ids: myLogs.map((l) => l.id),
          byName: myLogs.length
            ? (users.find((x) => x.id === myLogs[0].by)?.name ?? null)
            : null,
          photos: photos.find((x) => x.projectId === p.id)?._count._all ?? 0,
        },
        logNeeded: isWorking && myLogs.length === 0,
        receipts,
        issues: canExp
          ? (issues.find((x) => x.projectId === p.id)?._count._all ?? 0)
          : null,
        punch,
        punchOpen: punchRows.filter((x) => x.projectId === p.id).length,
        reviews,
        checks: checkRows.filter((x) => x.projectId === p.id),
      };
      return { ...card, todo: todoCount(card, today) };
    });
    cards.sort((a, b) => b.todo - a.todo || +b.working - +a.working);
    // 일하는 현장의 지금 날씨(기상청). 현장 주소에 지역이 없으면 회사 주소로 본다
    const company = await this.prisma.setting.findUnique({
      where: { key: 'company.profile' },
    });
    const raw = (company?.value as { address?: unknown } | null)?.address;
    const home = typeof raw === 'string' ? raw : '';
    const weather = await Promise.all(
      cards.map(async (c) => {
        if (!c.working) return null;
        const a = knownPlace(c.address) ? c.address : home;
        return this.weather.now(a, regionOf(a));
      }),
    );
    return {
      today,
      tomorrow,
      scope,
      mineCount,
      projects: cards.map((c, i) => ({ ...c, weather: weather[i] })),
      asVisits: canAs ? asRows : null,
      summary: {
        todo: cards.reduce((a, c) => a + c.todo, 0),
        logsMissing: cards.filter((c) => c.logNeeded).length,
        tasks: cards.reduce(
          (a, c) => a + c.tasks.filter((t) => t.state !== 'tomorrow').length,
          0,
        ),
        receipts: canExp
          ? cards.reduce((a, c) => a + (c.receipts?.length ?? 0), 0)
          : null,
        punch: cards.reduce((a, c) => a + c.punch.length, 0),
        reviews: pending
          ? cards.reduce((a, c) => a + (c.reviews?.length ?? 0), 0)
          : null,
        checks: cards.reduce((a, c) => a + c.checks.length, 0),
      },
    };
  }
}
