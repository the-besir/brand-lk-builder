import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, ProjectCheck } from '@prisma/client';
import { FALLBACK_TRADE, type ChecklistSort } from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { day, isBoss } from '../work-lib';
import { dueOf, ymd, type DueTask } from './board-lib';
import { BOARD_KEYS, BoardService } from './board.service';
import type {
  CheckCreateDto,
  CheckFieldsDto,
  CheckPatchDto,
  OfficeCheckPatchDto,
  TemplateCreateDto,
  TemplatePatchDto,
} from './board.dto';

type TaskLite = DueTask & { trade: string };

/** 사무실 할 일 화면(OfCheck)이 읽는 모양. office 묶음도 이 함수로 바꿔 쓰면 된다 */
export function toOfficeCheck(
  c: ProjectCheck,
  task: DueTask | null | undefined,
  projectName?: string,
) {
  return {
    id: c.id,
    title: c.title,
    detail: c.detail,
    startDate: ymd(c.startDate),
    dueDate: dueOf(c, task),
    dueTime: c.dueTime,
    assigneeIds: c.assigneeIds,
    tag: c.tag,
    visibility: c.visibility,
    important: c.important,
    doneAt: c.doneAt?.toISOString() ?? null,
    by: c.by,
    createdAt: c.createdAt.toISOString(),
    projectId: c.projectId,
    project: projectName,
    trade: c.trade,
    dueTask: c.dueTaskId && task ? task.name : null,
  };
}

/**
 * 현장 체크리스트 · 체크리스트 창고(공정별 모음 · 세트).
 * 마감은 날짜 고정이거나 공정 일정 연동(첫날 · 마지막날 ± 일수). 연동 마감은 읽을 때 계산하므로 일정이 옮겨지면 따라간다.
 * 공개 범위(visibility)는 사무실 할 일과 같다: ALL 전체 · EXEC 대표 · 총괄 · ME 적은 사람과 담당자.
 */
@Injectable()
export class ChecklistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly board: BoardService,
  ) {}

  /* ───────── 읽기 도우미 ───────── */

  private async isExec(u: AuthUser) {
    if (isBoss(u)) return true;
    const p = await this.prisma.staffProfile.findUnique({
      where: { userId: u.id },
      select: { orgRole: true },
    });
    return p?.orgRole === 'OWNER' || p?.orgRole === 'GM';
  }

  /** 이 사람이 볼 수 있는 항목만 거르는 조건 */
  private async seeWhere(u: AuthUser): Promise<Prisma.ProjectCheckWhereInput> {
    const mine: Prisma.ProjectCheckWhereInput[] = [
      { visibility: 'ALL' },
      { by: u.id },
      { assigneeIds: { has: u.id } },
    ];
    if (await this.isExec(u)) mine.push({ visibility: 'EXEC' });
    return { OR: mine };
  }

  private async tasksOf(projectIds: string[]) {
    if (!projectIds.length) return new Map<string, TaskLite>();
    const ts = await this.prisma.scheduleTask.findMany({
      where: { projectId: { in: projectIds } },
      select: {
        id: true,
        name: true,
        trade: true,
        startDate: true,
        endDate: true,
      },
    });
    return new Map(ts.map((t) => [t.id, t]));
  }

  private async shapeAll(rows: ProjectCheck[]) {
    const tasks = await this.tasksOf([
      ...new Set(rows.map((r) => r.projectId)),
    ]);
    const uids = [
      ...new Set(
        rows
          .flatMap((r) => [...r.assigneeIds, r.by, r.doneBy])
          .filter((x): x is string => !!x),
      ),
    ];
    const names = new Map(
      uids.length
        ? (
            await this.prisma.user.findMany({
              where: { id: { in: uids } },
              select: { id: true, name: true },
            })
          ).map((x) => [x.id, x.name])
        : [],
    );
    return rows.map((c) => {
      const t = c.dueTaskId ? tasks.get(c.dueTaskId) : undefined;
      const linked = !!(c.dueTaskId && t);
      return {
        id: c.id,
        projectId: c.projectId,
        text: c.title,
        trade: c.trade,
        due: dueOf(c, t),
        dueDate: linked ? null : ymd(c.dueDate),
        startDate: ymd(c.startDate),
        dueTime: c.dueTime,
        dueTaskId: linked ? c.dueTaskId : null,
        dueTaskName: linked ? t.name : null,
        dueOffset: linked ? (c.dueOffset ?? 0) : null,
        dueBase: linked
          ? ((c.dueBase as 'START' | 'END' | null) ?? 'START')
          : null,
        assigneeIds: c.assigneeIds,
        assignees: c.assigneeIds
          .map((x) => names.get(x))
          .filter((x): x is string => !!x),
        doneAt: c.doneAt?.toISOString() ?? null,
        doneByName: c.doneBy ? (names.get(c.doneBy) ?? null) : null,
        sort: c.sort,
        byName: c.by ? (names.get(c.by) ?? null) : null,
        createdAt: c.createdAt.toISOString(),
      };
    });
  }

  private async one(u: AuthUser, id: string) {
    const c = await this.prisma.projectCheck.findFirst({
      where: { id, ...(await this.seeWhere(u)) },
    });
    if (!c) throw new NotFoundException('체크리스트 항목을 찾지 못했어요.');
    return c;
  }

  private async projectLite(id: string) {
    const p = await this.prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, name: true, alias: true, colorKey: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    return p;
  }

  /* ───────── 목록 ───────── */

  async listOne(u: AuthUser, projectId: string) {
    const project = await this.projectLite(projectId);
    const rows = await this.prisma.projectCheck.findMany({
      where: { projectId, ...(await this.seeWhere(u)) },
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
    });
    const sort =
      (await this.board.setting<ChecklistSort>(
        BOARD_KEYS.checkSort(projectId),
      )) ?? 'DUE';
    return { project, sort, items: await this.shapeAll(rows) };
  }

  /** 모든 현장 (현장 일정 화면 아래 묶음): 안 끝난 항목 전부 + 최근 30일 안에 끝낸 항목 */
  async listAll(u: AuthUser) {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const rows = await this.prisma.projectCheck.findMany({
      where: {
        AND: [
          await this.seeWhere(u),
          { OR: [{ doneAt: null }, { doneAt: { gte: since } }] },
        ],
      },
      orderBy: [{ projectId: 'asc' }, { sort: 'asc' }],
      take: 3000,
    });
    const projects = await this.prisma.project.findMany({
      where: {
        id: { in: [...new Set(rows.map((r) => r.projectId))] },
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        alias: true,
        colorKey: true,
        status: true,
      },
      orderBy: [{ startDate: { sort: 'asc', nulls: 'last' } }],
    });
    const live = new Set(projects.map((p) => p.id));
    return {
      projects,
      items: await this.shapeAll(rows.filter((r) => live.has(r.projectId))),
    };
  }

  /* ───────── 항목 쓰기 ───────── */

  /** 마감 칸: dueTaskId 를 보내면 연동, dueDate 를 보내면 고정(연동 해제) */
  private async dueData(projectId: string, d: CheckFieldsDto) {
    const out: Prisma.ProjectCheckUncheckedUpdateInput = {};
    if (d.dueTaskId) {
      const t = await this.prisma.scheduleTask.findFirst({
        where: { id: d.dueTaskId, projectId },
        select: { id: true },
      });
      if (!t) throw new BadRequestException('연동할 일정을 찾지 못했어요.');
      out.dueTaskId = t.id;
      out.dueOffset = d.dueOffset ?? 0;
      out.dueBase = d.dueBase ?? 'START';
      out.dueDate = null;
      out.startDate = null;
      out.dueTime = null;
    } else if (d.dueDate !== undefined) {
      out.dueTaskId = null;
      out.dueOffset = null;
      out.dueBase = null;
      out.dueDate = d.dueDate ? day(d.dueDate) : null;
      const start =
        d.startDate && d.dueDate && d.startDate <= d.dueDate
          ? d.startDate
          : null;
      out.startDate = start ? day(start) : null;
      out.dueTime = d.dueDate ? (d.dueTime ?? null) : null;
    } else {
      if (d.startDate !== undefined)
        out.startDate = d.startDate ? day(d.startDate) : null;
      if (d.dueTime !== undefined) out.dueTime = d.dueTime;
    }
    return out;
  }

  private async staffIds(ids: string[] | undefined) {
    if (!ids?.length) return [];
    const us = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    const ok = new Set(us.map((x) => x.id));
    return [...new Set(ids)].filter((x) => ok.has(x));
  }

  async create(u: AuthUser, d: CheckCreateDto) {
    await this.projectLite(d.projectId);
    const title = d.text?.trim();
    if (!title) throw new BadRequestException('할 일을 적어 주세요.');
    const last = await this.prisma.projectCheck.findFirst({
      where: { projectId: d.projectId },
      orderBy: { sort: 'desc' },
      select: { sort: true },
    });
    const c = await this.prisma.projectCheck.create({
      data: {
        ...((await this.dueData(d.projectId, d)) as Omit<
          Prisma.ProjectCheckUncheckedCreateInput,
          'projectId' | 'title'
        >),
        projectId: d.projectId,
        title,
        trade: d.trade?.trim() || null,
        assigneeIds: await this.staffIds(d.assigneeIds),
        sort: (last?.sort ?? -1) + 1,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'board.check.create',
      target: 'ProjectCheck',
      targetId: c.id,
      diff: { projectId: d.projectId, title },
    });
    return (await this.shapeAll([c]))[0];
  }

  async patch(u: AuthUser, id: string, d: CheckPatchDto) {
    const c = await this.one(u, id);
    const data: Prisma.ProjectCheckUncheckedUpdateInput = {
      ...(await this.dueData(c.projectId, d)),
    };
    if (d.text !== undefined) {
      if (!d.text.trim()) throw new BadRequestException('할 일을 적어 주세요.');
      data.title = d.text.trim();
    }
    if (d.trade !== undefined) data.trade = d.trade?.trim() || null;
    if (d.assigneeIds !== undefined)
      data.assigneeIds = await this.staffIds(d.assigneeIds);
    if (d.done !== undefined) {
      data.doneAt = d.done ? (c.doneAt ?? new Date()) : null;
      data.doneBy = d.done ? (c.doneBy ?? u.id) : null;
    }
    const n = await this.prisma.projectCheck.update({ where: { id }, data });
    await this.audit.log({
      actor: u,
      action: 'board.check.update',
      target: 'ProjectCheck',
      targetId: id,
      diff: { ...d },
    });
    return (await this.shapeAll([n]))[0];
  }

  async remove(u: AuthUser, id: string) {
    const c = await this.one(u, id);
    await this.prisma.projectCheck.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'board.check.delete',
      target: 'ProjectCheck',
      targetId: id,
      diff: { projectId: c.projectId, title: c.title },
    });
    return { ok: true };
  }

  async setSort(u: AuthUser, projectId: string, mode: ChecklistSort) {
    await this.projectLite(projectId);
    const key = BOARD_KEYS.checkSort(projectId);
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: mode, updatedBy: u.id },
      update: { value: mode, updatedBy: u.id },
    });
    return { ok: true, sort: mode };
  }

  async reorder(u: AuthUser, projectId: string, ids: string[]) {
    await this.projectLite(projectId);
    const rows = await this.prisma.projectCheck.findMany({
      where: { projectId, id: { in: ids } },
      select: { id: true },
    });
    const ok = new Set(rows.map((r) => r.id));
    const order = [...new Set(ids)].filter((x) => ok.has(x));
    await this.prisma.$transaction(
      order.map((id, i) =>
        this.prisma.projectCheck.update({ where: { id }, data: { sort: i } }),
      ),
    );
    return this.listOne(u, projectId);
  }

  /* ───────── 창고 → 현장 ───────── */

  /** 창고 항목들을 현장에 담는다. 같은 글(공정 포함)이 이미 있으면 건너뛴다. offset 이 있으면 그 공정의 첫 일정에 연동 */
  private async pour(
    u: AuthUser,
    projectId: string,
    tpls: {
      trade: string;
      text: string;
      offset: number | null;
      base: string;
    }[],
  ) {
    const [have, tasks, last] = await Promise.all([
      this.prisma.projectCheck.findMany({
        where: { projectId },
        select: { title: true, trade: true },
      }),
      this.prisma.scheduleTask.findMany({
        where: { projectId },
        orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
        select: { id: true, trade: true },
      }),
      this.prisma.projectCheck.findFirst({
        where: { projectId },
        orderBy: { sort: 'desc' },
        select: { sort: true },
      }),
    ]);
    const key = (trade: string | null, text: string) =>
      `${trade ?? ''}\u0000${text.trim()}`;
    const seen = new Set(have.map((h) => key(h.trade, h.title)));
    let sort = (last?.sort ?? -1) + 1;
    const data: Prisma.ProjectCheckCreateManyInput[] = [];
    let skipped = 0;
    for (const t of tpls) {
      const k = key(t.trade, t.text);
      if (seen.has(k)) {
        skipped++;
        continue;
      }
      seen.add(k);
      const task =
        t.offset != null ? tasks.find((x) => x.trade === t.trade) : undefined;
      data.push({
        projectId,
        title: t.text.trim(),
        trade: t.trade,
        sort: sort++,
        by: u.id,
        ...(task && {
          dueTaskId: task.id,
          dueOffset: t.offset,
          dueBase: t.base === 'END' ? 'END' : 'START',
        }),
      });
    }
    if (data.length) await this.prisma.projectCheck.createMany({ data });
    await this.audit.log({
      actor: u,
      action: 'board.check.pour',
      target: 'Project',
      targetId: projectId,
      diff: { added: data.length, skipped },
    });
    return { added: data.length, skipped };
  }

  async fromStore(u: AuthUser, projectId: string, templateIds: string[]) {
    await this.projectLite(projectId);
    const tpls = await this.prisma.checkTemplate.findMany({
      where: { id: { in: templateIds } },
      orderBy: [{ trade: 'asc' }, { sort: 'asc' }],
    });
    const r = await this.pour(u, projectId, tpls);
    return { ...(await this.listOne(u, projectId)), ...r };
  }

  /** 이 현장 일정에 잡힌 공정의 창고 항목 전부 */
  async fromSchedule(u: AuthUser, projectId: string) {
    await this.projectLite(projectId);
    const ts = await this.prisma.scheduleTask.findMany({
      where: { projectId },
      orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
      select: { trade: true },
    });
    const trades = [...new Set(ts.map((t) => t.trade))];
    const tpls = trades.length
      ? await this.prisma.checkTemplate.findMany({
          where: { trade: { in: trades } },
          orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
        })
      : [];
    // 일정 순서대로 담는다
    tpls.sort((a, b) => trades.indexOf(a.trade) - trades.indexOf(b.trade));
    const r = await this.pour(u, projectId, tpls);
    return {
      ...(await this.listOne(u, projectId)),
      ...r,
      trades: trades.length,
    };
  }

  /** 현장 항목을 창고에 넣는다. 공정이 없으면 기타 공정으로, 연동 마감이면 그 규칙도 같이 */
  async toStore(u: AuthUser, ids: string[]) {
    const items = await this.prisma.projectCheck.findMany({
      where: { id: { in: ids }, ...(await this.seeWhere(u)) },
      orderBy: [{ sort: 'asc' }],
    });
    const all = await this.prisma.checkTemplate.findMany({
      select: { trade: true, text: true, sort: true },
    });
    const seen = new Set(all.map((t) => `${t.trade}\u0000${t.text}`));
    const maxSort = new Map<string, number>();
    for (const t of all)
      maxSort.set(t.trade, Math.max(maxSort.get(t.trade) ?? -1, t.sort));
    const data: Prisma.CheckTemplateCreateManyInput[] = [];
    let skipped = 0;
    for (const c of items) {
      const trade = c.trade ?? FALLBACK_TRADE;
      const k = `${trade}\u0000${c.title}`;
      if (seen.has(k)) {
        skipped++;
        continue;
      }
      seen.add(k);
      const sort = (maxSort.get(trade) ?? -1) + 1;
      maxSort.set(trade, sort);
      data.push({
        trade,
        text: c.title,
        offset: c.dueTaskId ? (c.dueOffset ?? 0) : null,
        base: c.dueBase === 'END' ? 'END' : 'START',
        sort,
        by: u.id,
      });
    }
    if (data.length) await this.prisma.checkTemplate.createMany({ data });
    await this.audit.log({
      actor: u,
      action: 'board.template.fromChecks',
      target: 'CheckTemplate',
      diff: { added: data.length, skipped },
    });
    return { added: data.length, skipped, templates: await this.templates() };
  }

  /* ───────── 창고 ───────── */

  private shapeTpl(t: Prisma.CheckTemplateGetPayload<object>) {
    return {
      id: t.id,
      trade: t.trade,
      text: t.text,
      setName: t.setName,
      offset: t.offset,
      base: t.base === 'END' ? 'END' : 'START',
      sort: t.sort,
    };
  }

  async templates() {
    const ts = await this.prisma.checkTemplate.findMany({
      orderBy: [{ trade: 'asc' }, { sort: 'asc' }, { createdAt: 'asc' }],
    });
    return ts.map((t) => this.shapeTpl(t));
  }

  async addTemplate(u: AuthUser, d: TemplateCreateDto) {
    const text = d.text.trim();
    const trade = d.trade.trim();
    if (!text || !trade)
      throw new BadRequestException('공정과 할 일을 적어 주세요.');
    const dup = await this.prisma.checkTemplate.findFirst({
      where: { trade, text },
    });
    if (dup) throw new BadRequestException('같은 항목이 이미 창고에 있어요.');
    const last = await this.prisma.checkTemplate.findFirst({
      where: { trade },
      orderBy: { sort: 'desc' },
      select: { sort: true },
    });
    const t = await this.prisma.checkTemplate.create({
      data: {
        trade,
        text,
        offset: d.offset ?? null,
        base: d.base ?? 'START',
        sort: (last?.sort ?? -1) + 1,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'board.template.create',
      target: 'CheckTemplate',
      targetId: t.id,
      diff: { trade, text },
    });
    return this.shapeTpl(t);
  }

  async patchTemplate(u: AuthUser, id: string, d: TemplatePatchDto) {
    const t = await this.prisma.checkTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('창고 항목을 찾지 못했어요.');
    if (d.text !== undefined && !d.text.trim())
      throw new BadRequestException('할 일을 적어 주세요.');
    const n = await this.prisma.checkTemplate.update({
      where: { id },
      data: {
        text: d.text?.trim(),
        offset: d.offset,
        base: d.base,
        setName:
          d.setName === undefined ? undefined : d.setName?.trim() || null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'board.template.update',
      target: 'CheckTemplate',
      targetId: id,
      diff: { ...d },
    });
    return this.shapeTpl(n);
  }

  async removeTemplates(u: AuthUser, ids: string[]) {
    const r = await this.prisma.checkTemplate.deleteMany({
      where: { id: { in: ids } },
    });
    await this.audit.log({
      actor: u,
      action: 'board.template.delete',
      target: 'CheckTemplate',
      diff: { ids, count: r.count },
    });
    return { ok: true, removed: r.count };
  }

  async setTemplates(u: AuthUser, ids: string[], setName: string | null) {
    await this.prisma.checkTemplate.updateMany({
      where: { id: { in: ids } },
      data: { setName: setName?.trim() || null },
    });
    await this.audit.log({
      actor: u,
      action: 'board.template.set',
      target: 'CheckTemplate',
      diff: { ids, setName },
    });
    return this.templates();
  }

  /* ───────── 사무실 할 일 화면 (office/checks) ───────── */

  private async officeShape(c: ProjectCheck) {
    const [t, p] = await Promise.all([
      c.dueTaskId
        ? this.prisma.scheduleTask.findUnique({
            where: { id: c.dueTaskId },
            select: { id: true, name: true, startDate: true, endDate: true },
          })
        : null,
      this.prisma.project.findUnique({
        where: { id: c.projectId },
        select: { name: true },
      }),
    ]);
    return toOfficeCheck(c, t, p?.name);
  }

  async officePatch(u: AuthUser, id: string, d: OfficeCheckPatchDto) {
    const c = await this.one(u, id);
    const data: Prisma.ProjectCheckUncheckedUpdateInput = {};
    if (d.title !== undefined) {
      if (!d.title.trim())
        throw new BadRequestException('할 일을 적어 주세요.');
      data.title = d.title.trim();
    }
    if (d.detail !== undefined) data.detail = d.detail?.trim() || null;
    if (d.dueDate !== undefined) {
      // 날짜를 보내면 공정 연동이 풀린다
      data.dueTaskId = null;
      data.dueOffset = null;
      data.dueBase = null;
      data.dueDate = d.dueDate ? day(d.dueDate) : null;
    }
    if (d.startDate !== undefined)
      data.startDate = d.startDate ? day(d.startDate) : null;
    if (d.dueTime !== undefined) data.dueTime = d.dueTime;
    if (d.assigneeIds !== undefined)
      data.assigneeIds = await this.staffIds(d.assigneeIds);
    if (d.tag !== undefined) data.tag = d.tag?.trim() || null;
    if (d.visibility !== undefined) data.visibility = d.visibility;
    if (d.important !== undefined) data.important = d.important;
    if (d.done !== undefined) {
      data.doneAt = d.done ? (c.doneAt ?? new Date()) : null;
      data.doneBy = d.done ? (c.doneBy ?? u.id) : null;
    }
    const n = await this.prisma.projectCheck.update({ where: { id }, data });
    await this.audit.log({
      actor: u,
      action: 'board.check.update',
      target: 'ProjectCheck',
      targetId: id,
      diff: { ...d },
    });
    return this.officeShape(n);
  }
}
