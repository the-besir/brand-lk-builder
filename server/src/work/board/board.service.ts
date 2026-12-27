import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma, ScheduleTask } from '@prisma/client';
import {
  BOARD_COPY_DEFAULT,
  BOARD_NOTICE_DEFAULT,
  BOARD_PREFS_DEFAULT,
  COMPANY_DEFAULT,
  PROJECT_COLORS,
  matchTrade,
  mergeTrades,
  projectState,
  splitTime,
  type BoardTrade,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { decryptField } from '../../common/crypto';
import { syncDueDates } from '../../interior/billing.service';
import { PrismaService } from '../../prisma/prisma.service';
import { occurrences } from '../office/office-calc';
import { day, kstToday } from '../work-lib';
import {
  addDays,
  cleanColors,
  cleanCopy,
  cleanNotice,
  cleanPrefs,
  diffDays,
  dueOf,
  pushSpans,
  statusesOf,
  ymd,
} from './board-lib';
import type {
  ColorsDto,
  CopyDto,
  NoticeDto,
  OverviewQueryDto,
  TaskFieldsDto,
  TaskItemDto,
  TaskPatchDto,
  TradesDto,
} from './board.dto';

/** Setting 키 */
export const BOARD_KEYS = {
  trades: 'board.trades',
  colors: 'board.colors',
  copy: 'board.copy',
  notice: 'board.notice',
  prefs: (userId: string) => `board.prefs.${userId}`,
  checkSort: (projectId: string) => `board.checklist.sort.${projectId}`,
} as const;

const projectSelect = {
  id: true,
  name: true,
  alias: true,
  colorKey: true,
  status: true,
  startDate: true,
  endDate: true,
  completedOn: true,
  managerIds: true,
  address: true,
  areaPyeong: true,
  siteInfo: true,
} satisfies Prisma.ProjectSelect;
type ProjectRow = Prisma.ProjectGetPayload<{ select: typeof projectSelect }>;
type Extra = Awaited<
  ReturnType<PrismaService['boardTaskExtra']['findMany']>
>[number];

/** 일정판 막대에 쓰는 현장 이름: 별칭 → 이름 앞 네 글자 */
const aliasOf = (p: { alias: string | null; name: string }) =>
  p.alias?.trim() || p.name.slice(0, 4);
const MAX_SPAN_DAYS = 1200;

/**
 * 현장 일정판(메뉴 sched) · 현장 일정 달력(프로젝트 안) · 입주민 안내문 · 일정 복사.
 * 공정은 기존 ScheduleTask 를 그대로 쓰고, 일정판에만 있는 칸(협력팀 여럿 · 직원 · 시각 · 확정/가예약 · 고객 숨김)은 BoardTaskExtra 에 둔다.
 * 공정 날짜가 바뀌면 수금 회차 예정일(syncDueDates)을 다시 맞춘다.
 */
@Injectable()
export class BoardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /* ───────── 설정 저장소 ───────── */

  async setting<T>(key: string): Promise<T | null> {
    const s = await this.prisma.setting.findUnique({ where: { key } });
    return (s?.value as T | undefined) ?? null;
  }

  private async put(u: AuthUser, key: string, value: unknown) {
    const v = value as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: v, updatedBy: u.id },
      update: { value: v, updatedBy: u.id },
    });
  }

  async trades(): Promise<BoardTrade[]> {
    return mergeTrades(await this.setting<BoardTrade[]>(BOARD_KEYS.trades));
  }
  async colors() {
    return cleanColors(await this.setting(BOARD_KEYS.colors));
  }
  async copy() {
    const s = await this.setting(BOARD_KEYS.copy);
    return s ? cleanCopy(s) : BOARD_COPY_DEFAULT;
  }
  async notice() {
    const s = await this.setting(BOARD_KEYS.notice);
    return s ? cleanNotice(s) : BOARD_NOTICE_DEFAULT;
  }
  async prefs(userId: string) {
    const s = await this.setting(BOARD_KEYS.prefs(userId));
    return { ...BOARD_PREFS_DEFAULT, ...cleanPrefs(s) };
  }

  /* ───────── 한 번에 받는 설정 (board/meta) ───────── */

  async meta(u: AuthUser) {
    const [
      users,
      profiles,
      vendors,
      vx,
      trades,
      colors,
      copy,
      notice,
      prefs,
      co,
    ] = await Promise.all([
      this.prisma.user.findMany({
        where: { active: true, kind: { in: ['ADMIN', 'STAFF'] } },
        select: { id: true, name: true, kind: true },
      }),
      this.prisma.staffProfile.findMany(),
      this.prisma.vendor.findMany({
        where: { active: true },
        orderBy: [{ trade: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.vendorExtra.findMany({
        select: { vendorId: true, kind: true, trades: true, favorite: true },
      }),
      this.trades(),
      this.colors(),
      this.copy(),
      this.notice(),
      this.prefs(u.id),
      this.setting<{ name?: string }>('company.profile'),
    ]);
    const prof = new Map(profiles.map((p) => [p.userId, p]));
    const vex = new Map(vx.map((x) => [x.vendorId, x]));
    const staff = users
      .map((x) => {
        const p = prof.get(x.id);
        return {
          id: x.id,
          name: x.name,
          jobRole: p?.jobRole ?? null,
          orgRole: p?.orgRole ?? (x.kind === 'ADMIN' ? 'OWNER' : 'MEMBER'),
          sort: p?.sort ?? 999,
        };
      })
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
      .map(({ sort: _s, ...x }) => x);
    return {
      me: u.id,
      today: kstToday(),
      company: { name: co?.name?.trim() || COMPANY_DEFAULT.name },
      users: staff,
      // 여러 공정 · 종류 · 즐겨찾기는 협력팀 화면(team)의 VendorExtra 에 있다
      vendors: vendors.map((v) => ({
        id: v.id,
        name: v.name,
        trade: v.trade,
        trades: vex.get(v.id)?.trades ?? [],
        kind: vex.get(v.id)?.kind ?? 'PARTNER',
        contactName: v.contactName,
        phone: decryptField(v.phoneEnc),
        favorite: vex.get(v.id)?.favorite ?? false,
      })),
      trades,
      colors,
      copy,
      notice,
      prefs,
    };
  }

  async savePrefs(u: AuthUser, data: Record<string, unknown>) {
    const cur = cleanPrefs(await this.setting(BOARD_KEYS.prefs(u.id)));
    const next = { ...cur, ...cleanPrefs(data) };
    await this.put(u, BOARD_KEYS.prefs(u.id), next);
    return { ...BOARD_PREFS_DEFAULT, ...next };
  }

  async saveTrades(u: AuthUser, d: TradesDto) {
    const seen = new Set<string>();
    const list: BoardTrade[] = [];
    for (const t of d.trades) {
      const name = t.name.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      list.push({
        name,
        ...(t.short?.trim() && { short: t.short.trim() }),
        words: [
          ...new Set((t.words ?? []).map((w) => w.trim()).filter(Boolean)),
        ],
        ...(t.hint?.trim() && { hint: t.hint.trim() }),
        ...(t.off && { off: true }),
        ...(t.custom && { custom: true }),
        ...(t.noise && { noise: t.noise }),
      });
    }
    if (!list.length)
      throw new BadRequestException('공정이 하나는 있어야 해요.');
    await this.put(u, BOARD_KEYS.trades, list);
    await this.audit.log({
      actor: u,
      action: 'board.trades',
      target: 'Setting',
      targetId: BOARD_KEYS.trades,
      diff: { count: list.length },
    });
    return mergeTrades(list);
  }

  async saveColors(u: AuthUser, d: ColorsDto) {
    const { projects, ...rest } = d;
    const colors = cleanColors(rest);
    await this.put(u, BOARD_KEYS.colors, colors);
    const changed: Record<string, string | null> = {};
    for (const [id, v] of Object.entries(projects ?? {})) {
      if (
        v !== null &&
        !(Number.isInteger(v) && v >= 0 && v < PROJECT_COLORS.length)
      )
        continue;
      changed[id] = v === null ? null : String(v);
    }
    if (Object.keys(changed).length) {
      await this.prisma.$transaction(
        Object.entries(changed).map(([id, colorKey]) =>
          this.prisma.project.updateMany({
            where: { id, deletedAt: null },
            data: { colorKey },
          }),
        ),
      );
    }
    await this.audit.log({
      actor: u,
      action: 'board.colors',
      target: 'Setting',
      targetId: BOARD_KEYS.colors,
      diff: { style: colors.style, projects: changed },
    });
    return colors;
  }

  async saveCopy(u: AuthUser, d: CopyDto) {
    const copy = cleanCopy(d);
    await this.put(u, BOARD_KEYS.copy, copy);
    await this.audit.log({
      actor: u,
      action: 'board.copy',
      target: 'Setting',
      targetId: BOARD_KEYS.copy,
    });
    return copy;
  }

  async saveNotice(u: AuthUser, d: NoticeDto) {
    const notice = cleanNotice(d);
    await this.put(u, BOARD_KEYS.notice, notice);
    await this.audit.log({
      actor: u,
      action: 'board.notice',
      target: 'Setting',
      targetId: BOARD_KEYS.notice,
    });
    return notice;
  }

  /* ───────── 모양 ───────── */

  private shapeProject(p: ProjectRow) {
    return {
      id: p.id,
      name: p.name,
      alias: aliasOf(p),
      colorKey: p.colorKey,
      status: p.status,
      state: projectState(p.status),
      startDate: ymd(p.startDate),
      endDate: ymd(p.endDate),
      completedOn: ymd(p.completedOn),
      managerIds: p.managerIds,
      address: p.address,
      areaPyeong: p.areaPyeong,
      siteInfo: p.siteInfo,
    };
  }

  /** 공정 + 일정판 칸 → BTask */
  private async shapeTasks(ts: ScheduleTask[]) {
    if (!ts.length) return [];
    const extras = await this.prisma.boardTaskExtra.findMany({
      where: { taskId: { in: ts.map((t) => t.id) } },
    });
    const ex = new Map(extras.map((e) => [e.taskId, e]));
    const byIds = [
      ...new Set(extras.map((e) => e.by).filter((x): x is string => !!x)),
    ];
    const names = byIds.length
      ? new Map(
          (
            await this.prisma.user.findMany({
              where: { id: { in: byIds } },
              select: { id: true, name: true },
            })
          ).map((x) => [x.id, x.name]),
        )
      : new Map<string, string>();
    return ts.map((t) => {
      const e: Extra | undefined = ex.get(t.id);
      const vendorIds = e?.vendorIds.length
        ? e.vendorIds
        : t.vendorId
          ? [t.vendorId]
          : [];
      return {
        id: t.id,
        projectId: t.projectId,
        sort: t.sort,
        trade: t.trade,
        name: t.name,
        startDate: ymd(t.startDate)!,
        endDate: ymd(t.endDate)!,
        done: t.done,
        vendor: t.vendor,
        vendorId: t.vendorId,
        vendorIds,
        userIds: e?.userIds ?? [],
        memo: t.memo,
        startTime: e?.startTime ?? null,
        confirmed: e?.confirmed ?? false,
        tentative: e?.tentative ?? false,
        hideFromClient: e?.hideFromClient ?? false,
        by: e?.by ?? null,
        byName: e?.by ? (names.get(e.by) ?? null) : null,
        createdAt: t.createdAt.toISOString(),
      };
    });
  }

  /* ───────── 모아 보기 ───────── */

  async overview(u: AuthUser, q: OverviewQueryDto) {
    const today = kstToday();
    const from = q.from?.slice(0, 10) ?? addDays(today, -7);
    let to = q.to?.slice(0, 10) ?? addDays(from, 41);
    if (to < from) throw new BadRequestException('기간을 확인해 주세요.');
    if (diffDays(from, to) > MAX_SPAN_DAYS) to = addDays(from, MAX_SPAN_DAYS);
    const statuses = statusesOf(q.states);
    const projects = await this.prisma.project.findMany({
      where: { deletedAt: null, ...(statuses && { status: { in: statuses } }) },
      select: projectSelect,
      orderBy: [
        { startDate: { sort: 'asc', nulls: 'last' } },
        { createdAt: 'asc' },
      ],
      take: 1000,
    });
    const ids = projects.map((p) => p.id);
    const f = day(from);
    const t = day(to);
    const [tasks, ms] = await Promise.all([
      this.prisma.scheduleTask.findMany({
        where: {
          projectId: { in: ids },
          startDate: { lte: t },
          endDate: { gte: f },
        },
        orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
      }),
      this.prisma.paymentMilestone.findMany({
        where: { projectId: { in: ids }, dueDate: { gte: f, lte: t } },
        include: { payments: { select: { amount: true } } },
        orderBy: [{ dueDate: 'asc' }, { sort: 'asc' }],
      }),
    ]);
    return {
      from,
      to,
      today,
      projects: projects.map((p) => this.shapeProject(p)),
      tasks: await this.shapeTasks(tasks),
      pays: ms.map((m) => {
        const paid = m.payments.reduce((a, x) => a + x.amount, 0);
        return {
          id: m.id,
          projectId: m.projectId,
          label: m.label,
          amount: m.amount,
          date: ymd(m.dueDate)!,
          paid,
          state:
            paid >= m.amount && m.amount > 0
              ? 'PAID'
              : paid > 0
                ? 'PARTIAL'
                : 'DUE',
        };
      }),
      office: await this.officeEvents(u, from, to),
    };
  }

  /**
   * 팀 일정(사무실 달력 OfficeEvent)을 일정판 모양(BOffice)으로. 반복 일정은 기간 안에서 펼친다.
   * 나만 보기(isPrivate) 일정은 적은 사람 · 담당자에게만 보인다.
   * projectId 를 주면 그 현장 일정만, 기간이 없으면 반복을 1년만 펼친다.
   */
  async officeEvents(
    u: AuthUser,
    from: string | null,
    to: string | null,
    projectId?: string,
  ) {
    const lo = from ?? '2000-01-01';
    const hi = to ?? addDays(kstToday(), 365);
    const rows = await this.prisma.officeEvent.findMany({
      where: {
        ...(projectId && { projectId }),
        date: { lte: day(hi) },
        OR: [
          { repeat: null, endDate: null, date: { gte: day(lo) } },
          { repeat: null, endDate: { gte: day(lo) } },
          { repeat: { not: null } },
        ],
      },
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
      take: 3000,
    });
    const out: {
      id: string;
      title: string;
      date: string;
      endDate: string;
      time: string | null;
      tag: string | null;
      projectId: string | null;
      assigneeIds: string[];
      allStaff: boolean;
      isPrivate: boolean;
    }[] = [];
    for (const e of rows) {
      if (e.isPrivate && e.by !== u.id && !e.assigneeIds.includes(u.id))
        continue;
      const date = ymd(e.date)!;
      const len = e.endDate ? diffDays(date, ymd(e.endDate)!) : 0;
      const days = occurrences(
        {
          date,
          endDate: ymd(e.endDate),
          repeat: e.repeat,
          repeatUntil: ymd(e.repeatUntil),
        },
        lo,
        hi,
      );
      for (const d of days)
        out.push({
          id: e.repeat ? `${e.id}_${d}` : e.id,
          title: e.title,
          date: d,
          endDate: addDays(d, len),
          time: e.time,
          tag: e.tag,
          projectId: e.projectId,
          assigneeIds: e.assigneeIds,
          allStaff: e.allStaff,
          isPrivate: e.isPrivate,
        });
    }
    return out;
  }

  /* ───────── 현장 하나 ───────── */

  async projectRow(id: string) {
    const p = await this.prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: {
        ...projectSelect,
        estimate: { select: { items: { select: { trade: true } } } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    return p;
  }

  async project(id: string, u?: AuthUser) {
    const p = await this.projectRow(id);
    const tasks = await this.prisma.scheduleTask.findMany({
      where: { projectId: id },
      orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
    });
    return {
      project: this.shapeProject(p),
      tasks: await this.shapeTasks(tasks),
      estimateTrades: [...new Set(p.estimate?.items.map((i) => i.trade) ?? [])],
      office: u ? await this.officeEvents(u, null, null, id) : [],
    };
  }

  /** 일정 복사 글에 넣을 출입 번호 · 담당자 이름 */
  async copyInfo(idsCsv: string) {
    const ids = [
      ...new Set(
        idsCsv
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ].slice(0, 100);
    const ps = await this.prisma.project.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, doorCode: true, managerIds: true },
    });
    const us = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ps.flatMap((p) => p.managerIds))] } },
      select: { id: true, name: true },
    });
    const names = new Map(us.map((x) => [x.id, x.name]));
    return ps.map((p) => ({
      id: p.id,
      door: decryptField(p.doorCode),
      managers: p.managerIds
        .map((x) => names.get(x))
        .filter((x): x is string => !!x),
    }));
  }

  /* ───────── 일정 쓰기 ───────── */

  /** 협력팀 · 직원 id 중 실제 있는 것만 (순서 유지) */
  private async people(vendorIds?: string[], userIds?: string[]) {
    const vs: { id: string; name: string }[] = vendorIds?.length
      ? await this.prisma.vendor.findMany({
          where: { id: { in: vendorIds } },
          select: { id: true, name: true },
        })
      : [];
    const us: { id: string }[] = userIds?.length
      ? await this.prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true },
        })
      : [];
    const vm = new Map(vs.map((v) => [v.id, v.name]));
    const uset = new Set(us.map((x) => x.id));
    return {
      vendors: (vendorIds ?? [])
        .filter((x) => vm.has(x))
        .map((id) => ({ id, name: vm.get(id)! })),
      users: (userIds ?? []).filter((x) => uset.has(x)),
    };
  }

  /** 확정과 가예약은 함께 켜지지 않는다: 이번에 켠 쪽을 남긴다 */
  private marks(d: TaskFieldsDto) {
    const out: { confirmed?: boolean; tentative?: boolean } = {};
    if (d.confirmed !== undefined) out.confirmed = d.confirmed;
    if (d.tentative !== undefined) out.tentative = d.tentative;
    if (out.confirmed && out.tentative) out.tentative = false;
    else if (out.confirmed) out.tentative = false;
    else if (out.tentative) out.confirmed = false;
    return out;
  }

  async addTasks(u: AuthUser, projectId: string, items: TaskItemDto[]) {
    await this.projectRow(projectId);
    if (!items.length) throw new BadRequestException('넣을 일정이 없어요.');
    const trades = await this.trades();
    const last = await this.prisma.scheduleTask.findFirst({
      where: { projectId },
      orderBy: { sort: 'desc' },
      select: { sort: true },
    });
    let sort = (last?.sort ?? -1) + 1;
    const rows: {
      task: Prisma.ScheduleTaskCreateManyInput;
      extra: Prisma.BoardTaskExtraCreateManyInput;
    }[] = [];
    for (const d of items) {
      if (!d.name?.trim())
        throw new BadRequestException('일정 이름을 적어 주세요.');
      if (!d.startDate) throw new BadRequestException('날짜를 골라 주세요.');
      const sp = splitTime(d.name);
      const name = sp.text.trim();
      const startDate = d.startDate.slice(0, 10);
      const endDate = (d.endDate ?? d.startDate).slice(0, 10);
      if (endDate < startDate)
        throw new BadRequestException('끝나는 날이 시작일보다 빨라요.');
      const { vendors, users } = await this.people(d.vendorIds, d.userIds);
      const id = randomUUID();
      rows.push({
        task: {
          id,
          projectId,
          sort: sort++,
          trade: d.trade?.trim() || matchTrade(name, trades),
          name,
          startDate: day(startDate),
          endDate: day(endDate),
          done: d.done ?? false,
          vendor: vendors[0]?.name ?? null,
          vendorId: vendors[0]?.id ?? null,
          memo: d.memo?.trim() || null,
        },
        extra: {
          taskId: id,
          projectId,
          vendorIds: vendors.map((v) => v.id),
          userIds: users,
          startTime: d.startTime ?? sp.time ?? null,
          ...this.marks(d),
          hideFromClient: d.hideFromClient ?? false,
          by: u.id,
        },
      });
    }
    await this.prisma.$transaction([
      this.prisma.scheduleTask.createMany({ data: rows.map((r) => r.task) }),
      this.prisma.boardTaskExtra.createMany({ data: rows.map((r) => r.extra) }),
    ]);
    await this.afterChange(projectId);
    await this.audit.log({
      actor: u,
      action: 'board.task.create',
      target: 'Project',
      targetId: projectId,
      diff: {
        tasks: rows.map((r) => ({
          id: r.task.id,
          name: r.task.name,
          startDate: ymd(r.task.startDate as Date),
        })),
      },
    });
    return this.project(projectId);
  }

  /** 여러 일정 한 번에 고치기 (옮기기 · 협력팀 붙이기) */
  async patchTasks(u: AuthUser, projectId: string, items: TaskItemDto[]) {
    await this.projectRow(projectId);
    const ids = items.map((i) => i.id).filter((x): x is string => !!x);
    if (ids.length !== items.length)
      throw new BadRequestException('고칠 일정을 골라 주세요.');
    const found = await this.prisma.scheduleTask.findMany({
      where: { id: { in: ids }, projectId },
    });
    if (found.length !== new Set(ids).size)
      throw new NotFoundException('일정을 찾지 못했어요. 새로 고침 해 주세요.');
    const byId = new Map(found.map((t) => [t.id, t]));
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    for (const d of items)
      ops.push(...(await this.patchOps(byId.get(d.id!)!, d)));
    await this.prisma.$transaction(ops);
    await this.afterChange(projectId);
    await this.audit.log({
      actor: u,
      action: 'board.task.update',
      target: 'Project',
      targetId: projectId,
      diff: { items: items as unknown as Prisma.InputJsonValue },
    });
    return this.project(projectId);
  }

  async patchTask(
    u: AuthUser,
    projectId: string,
    tid: string,
    d: TaskPatchDto,
  ) {
    const t = await this.prisma.scheduleTask.findFirst({
      where: { id: tid, projectId },
    });
    if (!t) throw new NotFoundException('일정을 찾지 못했어요.');
    const ops = await this.patchOps(t, d);
    const oldEnd = ymd(t.endDate)!;
    const newEnd = d.endDate?.slice(0, 10) ?? oldEnd;
    const delta = diffDays(oldEnd, newEnd);
    let pushed = 0;
    if (d.shiftFollowing && delta !== 0) {
      // 이 일정이 끝난 뒤에 시작하는 아직 안 끝난 일정들
      const after = await this.prisma.scheduleTask.findMany({
        where: {
          projectId,
          id: { not: tid },
          done: false,
          startDate: { gt: t.endDate },
        },
      });
      const moved = pushSpans(
        after.map((x) => ({
          id: x.id,
          startDate: ymd(x.startDate)!,
          endDate: ymd(x.endDate)!,
        })),
        delta,
      );
      pushed = moved.length;
      for (const m of moved)
        ops.push(
          this.prisma.scheduleTask.update({
            where: { id: m.id },
            data: { startDate: day(m.startDate), endDate: day(m.endDate) },
          }),
        );
    }
    await this.prisma.$transaction(ops);
    await this.afterChange(projectId);
    await this.audit.log({
      actor: u,
      action: 'board.task.update',
      target: 'ScheduleTask',
      targetId: tid,
      diff: { ...d, pushed },
    });
    return this.project(projectId);
  }

  private async patchOps(t: ScheduleTask, d: TaskFieldsDto) {
    const start = d.startDate?.slice(0, 10) ?? ymd(t.startDate)!;
    const end = d.endDate?.slice(0, 10) ?? ymd(t.endDate)!;
    if (end < start)
      throw new BadRequestException('끝나는 날이 시작일보다 빨라요.');
    let vendorPart: Prisma.ScheduleTaskUpdateInput = {};
    const people: { vendorIds?: string[]; userIds?: string[] } = {};
    if (d.vendorIds !== undefined || d.userIds !== undefined) {
      const { vendors, users } = await this.people(d.vendorIds, d.userIds);
      if (d.vendorIds !== undefined) {
        people.vendorIds = vendors.map((v) => v.id);
        vendorPart = {
          vendor: vendors[0]?.name ?? null,
          vendorRef: vendors[0]
            ? { connect: { id: vendors[0].id } }
            : { disconnect: true },
        };
      }
      if (d.userIds !== undefined) people.userIds = users;
    }
    const extra = {
      ...people,
      ...(d.startTime !== undefined && { startTime: d.startTime }),
      ...this.marks(d),
      ...(d.hideFromClient !== undefined && {
        hideFromClient: d.hideFromClient,
      }),
    };
    const ops: Prisma.PrismaPromise<unknown>[] = [
      this.prisma.scheduleTask.update({
        where: { id: t.id },
        data: {
          name: d.name?.trim() || undefined,
          trade: d.trade?.trim() || undefined,
          startDate: day(start),
          endDate: day(end),
          done: d.done,
          memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
          ...vendorPart,
        },
      }),
    ];
    if (Object.keys(extra).length)
      ops.push(
        this.prisma.boardTaskExtra.upsert({
          where: { taskId: t.id },
          create: {
            taskId: t.id,
            projectId: t.projectId,
            vendorIds: t.vendorId ? [t.vendorId] : [],
            ...extra,
          },
          update: extra,
        }),
      );
    return ops;
  }

  async removeTask(u: AuthUser, projectId: string, tid: string) {
    const t = await this.prisma.scheduleTask.findFirst({
      where: { id: tid, projectId },
    });
    if (!t) throw new NotFoundException('일정을 찾지 못했어요.');
    // 이 일정에 연동한 체크리스트 마감은 지금 계산한 날짜로 굳혀 둔다
    const linked = await this.prisma.projectCheck.findMany({
      where: { dueTaskId: tid },
    });
    await this.prisma.$transaction([
      ...linked.map((c) =>
        this.prisma.projectCheck.update({
          where: { id: c.id },
          data: {
            dueTaskId: null,
            dueOffset: null,
            dueBase: null,
            dueDate: day(dueOf(c, t)!),
          },
        }),
      ),
      this.prisma.boardTaskExtra.deleteMany({ where: { taskId: tid } }),
      this.prisma.scheduleTask.delete({ where: { id: tid } }),
    ]);
    await this.afterChange(projectId);
    await this.audit.log({
      actor: u,
      action: 'board.task.delete',
      target: 'ScheduleTask',
      targetId: tid,
      diff: { projectId, name: t.name },
    });
    return this.project(projectId);
  }

  /** 공정이 바뀐 뒤: 수금 회차 예정일(중도금 = 6번째 공정 시작 등) 다시 맞추기 */
  private async afterChange(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, contractDate: true, startDate: true, endDate: true },
    });
    if (p) await syncDueDates(this.prisma, p);
  }
}
