import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { OfficeEvent, OfficeTodo, Prisma } from '@prisma/client';
import {
  LEAVE_DAYS,
  OFFICE_REPEAT_MAX_MONTHS,
  OFFICE_TAGS,
  isLeaveTag,
  milestoneState,
  projectState,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { decryptField } from '../../common/crypto';
import { ApprovalsService } from '../../approvals/approvals.service';
import { PrismaService } from '../../prisma/prisma.service';
import { day, DAY_MS, isBoss, iso, kstToday } from '../work-lib';
import { addMonths, occurrences } from './office-calc';
import { toOfficeCheck } from '../board/checklist.service';
import { OfficePeople } from './office-people';
import type { EventSaveDto, TodoSaveDto } from './office.dto';

/** 직원 승인 요청을 켰는지 (팀 관리가 고친다). 없으면 켬 */
export const REQUESTS_ON_KEY = 'office.requests.enabled';
/** 승인된 연차 요청 → 일정 */
export const LEAVE_APPROVAL = 'office.leave';

/** 완료한 할 일은 이만큼 지난 것까지 판에 남긴다 */
const DONE_KEEP_DAYS = 30;

const null0 = (v: string | null | undefined) => v?.trim() || null;
const dayOrNull = (v: string | null | undefined) => (v ? day(v) : null);

/**
 * 사무실: 공통 정보 · 팀 달력(일정 + 수금 + 중요 할 일) · 일정 · 할 일.
 * 할 일 판의 현장 체크리스트는 board 묶음의 ProjectCheck 를 읽는다. 고치기 · 완료 · 지우기(office/checks/*)는 board 묶음이 맡는다.
 */
@Injectable()
export class OfficeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly people: OfficePeople,
  ) {}

  /* ───────── 공통 ───────── */

  async base(u: AuthUser) {
    const [members, exec, projects, evTags, tdTags] = await Promise.all([
      this.people.members(),
      this.people.exec(u),
      this.prisma.project.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: {
          id: true,
          name: true,
          alias: true,
          colorKey: true,
          status: true,
          address: true,
          customerName: true,
          customerPhone: true,
        },
      }),
      this.prisma.officeEvent.findMany({
        where: { tag: { not: null } },
        distinct: ['tag'],
        select: { tag: true },
        take: 100,
      }),
      this.prisma.officeTodo.findMany({
        where: { tag: { not: null } },
        distinct: ['tag'],
        select: { tag: true },
        take: 100,
      }),
    ]);
    const fixed = new Set<string>([...OFFICE_TAGS, 'A/S']);
    const tags = [
      ...new Set(
        [...evTags, ...tdTags]
          .map((t) => t.tag!)
          .filter((t) => t && !fixed.has(t)),
      ),
    ].sort();
    const todos = await this.prisma.officeTodo.findMany({
      where: { doneAt: null, ...this.todoScope(u, exec) },
      select: { id: true },
    });
    return {
      me: { id: u.id, name: u.name, exec },
      members,
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        alias: p.alias,
        colorKey: p.colorKey,
        state: projectState(p.status),
        address: p.address,
        customerName: p.customerName,
        customerPhone: decryptField(p.customerPhone),
      })),
      tags,
      todoOpen: todos.length,
    };
  }

  /* ───────── 달력 ───────── */

  async calendar(u: AuthUser, from: string, to: string) {
    if (to < from)
      throw new BadRequestException('끝나는 날이 시작하는 날보다 빨라요.');
    if (day(to).getTime() - day(from).getTime() > 400 * DAY_MS)
      throw new BadRequestException('한 번에 400일까지 볼 수 있어요.');
    const exec = await this.people.exec(u);
    const [events, todos, pays, visits] = await Promise.all([
      this.expand(u, from, to),
      this.prisma.officeTodo.findMany({
        where: {
          important: true,
          ...this.todoScope(u, exec),
          dueDate: { gte: day(from), lte: day(to) },
        },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
      }),
      this.canSeePays(u) ? this.pays(from, to) : [],
      this.visits(u, from, to),
    ]);
    return {
      events,
      pays,
      visits,
      todos: todos.map((t) => this.todoView(t)),
    };
  }

  /**
   * 다른 메뉴에서 잡은 약속 (읽기 전용): 문의 상담 약속(LeadLog.scheduledAt) · A/S 방문(AsTicket.visitAt).
   * 그 메뉴를 볼 수 있는 사람에게만. 고치는 건 원래 화면에서
   */
  private async visits(u: AuthUser, from: string, to: string) {
    const can = (k: string) =>
      isBoss(u) || (!!u.access[k] && u.access[k] !== 'NONE');
    const range = { gte: day(from), lt: new Date(day(to).getTime() + DAY_MS) };
    const [logs, as] = await Promise.all([
      can('lead')
        ? this.prisma.leadLog.findMany({
            where: { scheduledAt: range },
            select: {
              id: true,
              content: true,
              scheduledAt: true,
              done: true,
              lead: { select: { id: true, name: true } },
            },
            orderBy: { scheduledAt: 'asc' },
            take: 300,
          })
        : [],
      can('as')
        ? this.prisma.asTicket.findMany({
            where: {
              visitAt: range,
              status: { not: 'CANCELED' },
              project: { deletedAt: null },
            },
            select: {
              id: true,
              no: true,
              title: true,
              visitAt: true,
              status: true,
              project: { select: { id: true, name: true } },
            },
            orderBy: { visitAt: 'asc' },
            take: 300,
          })
        : [],
    ]);
    // KST 날짜 · 시각 (자정이면 시각 없음)
    const kst = (d: Date) => {
      const k = new Date(d.getTime() + 9 * 3600_000).toISOString();
      const t = k.slice(11, 16);
      return { date: k.slice(0, 10), time: t === '00:00' ? null : t };
    };
    return [
      ...logs.map((l) => ({
        kind: 'lead' as const,
        id: l.id,
        title: `${l.lead.name} · ${l.content.split('\n')[0].slice(0, 40)}`,
        ...kst(l.scheduledAt!),
        done: l.done,
        href: `/lead?open=${l.lead.id}`,
      })),
      ...as.map((t) => ({
        kind: 'as' as const,
        id: t.id,
        title: `A/S 방문 · ${t.project.name} · ${t.title}`,
        ...kst(t.visitAt!),
        done: t.status === 'DONE',
        href: `/proj/${t.project.id}?tab=as`,
      })),
    ];
  }

  /** 수금 예정은 수금 · 손익 메뉴를 볼 수 있는 사람만 */
  private canSeePays(u: AuthUser) {
    return isBoss(u) || (!!u.access.fin && u.access.fin !== 'NONE');
  }

  private async pays(from: string, to: string) {
    const ms = await this.prisma.paymentMilestone.findMany({
      where: {
        dueDate: { gte: day(from), lte: day(to) },
        project: { deletedAt: null },
      },
      include: {
        payments: { orderBy: { paidAt: 'asc' } },
      },
      orderBy: [{ dueDate: 'asc' }, { sort: 'asc' }],
    });
    const today = kstToday();
    return ms.map((m) => {
      const paid = m.payments.reduce((a, p) => a + p.amount, 0);
      return {
        id: m.id,
        projectId: m.projectId,
        label: m.label,
        amount: m.amount,
        paid,
        dueDate: iso(m.dueDate),
        state: milestoneState(
          { amount: m.amount, paid, dueDate: iso(m.dueDate) },
          today,
        ),
        method: m.payments.at(-1)?.method ?? null,
        payments: m.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          paidAt: iso(p.paidAt),
        })),
      };
    });
  }

  /**
   * [from, to] 에 걸치는 일정을 날마다 펼친다 (반복 일정은 날마다 key 가 다르다).
   * 비공개 일정은 만든 사람 · 담당자 말고는 제목 · 메모 · 장소를 가린다.
   * board 묶음(현장 일정 판의 팀 일정)도 이것을 쓰면 된다.
   */
  async expand(u: AuthUser | null, from: string, to: string) {
    const rows = await this.prisma.officeEvent.findMany({
      where: {
        date: { lte: day(to) },
        OR: [
          {
            repeat: null,
            OR: [{ endDate: null }, { endDate: { gte: day(from) } }],
          },
          {
            repeat: { not: null },
            OR: [{ repeatUntil: null }, { repeatUntil: { gte: day(from) } }],
          },
        ],
      },
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
    });
    const out: ReturnType<OfficeService['eventView']>[] = [];
    for (const e of rows) {
      const rule = {
        date: iso(e.date),
        endDate: e.endDate ? iso(e.endDate) : null,
        repeat: e.repeat,
        repeatUntil: e.repeatUntil ? iso(e.repeatUntil) : null,
      };
      for (const d of occurrences(rule, from, to))
        out.push(this.eventView(e, d, u));
    }
    return out.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.time ?? '').localeCompare(b.time ?? ''),
    );
  }

  private eventView(e: OfficeEvent, date: string, u: AuthUser | null) {
    const hidden =
      e.isPrivate && !!u && e.by !== u.id && !e.assigneeIds.includes(u.id);
    const base = iso(e.date);
    const span =
      e.endDate && !e.repeat
        ? Math.round((e.endDate.getTime() - e.date.getTime()) / DAY_MS)
        : 0;
    return {
      id: e.id,
      key: `${e.id}@${date}`,
      title: hidden ? '비공개 일정' : e.title,
      date,
      endDate: span ? iso(new Date(day(date).getTime() + span * DAY_MS)) : null,
      baseDate: base,
      time: e.time,
      alarm: e.alarm,
      assigneeIds: e.assigneeIds,
      allStaff: e.allStaff,
      tag: e.tag,
      leaveDays: e.leaveDays,
      memo: hidden ? null : e.memo,
      projectId: e.projectId,
      place: hidden ? null : e.place,
      repeat: e.repeat,
      repeatUntil: e.repeatUntil ? iso(e.repeatUntil) : null,
      isPrivate: e.isPrivate,
      by: e.by,
    };
  }

  /* ───────── 일정 ───────── */

  private async mustUsers(ids: string[]) {
    const uniq = [...new Set(ids)];
    if (!uniq.length) return uniq;
    const n = await this.prisma.user.count({
      where: { id: { in: uniq }, kind: { in: ['ADMIN', 'STAFF'] } },
    });
    if (n !== uniq.length)
      throw new BadRequestException('담당자를 다시 골라 주세요.');
    return uniq;
  }

  private async mustProject(id: string | null | undefined) {
    if (!id) return;
    const p = await this.prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
  }

  /** 일정 저장 값 (만들기 · 고치기 공통). 연차 태그면 일수를 태그로 정한다 */
  private eventData(d: EventSaveDto, was?: OfficeEvent) {
    const date = d.date ?? (was ? iso(was.date) : undefined);
    if (!date) throw new BadRequestException('날짜를 골라 주세요.');
    const endDate =
      d.endDate === undefined
        ? was?.endDate
          ? iso(was.endDate)
          : null
        : d.endDate;
    if (endDate && endDate < date)
      throw new BadRequestException('끝나는 날이 시작하는 날보다 빨라요.');
    const tag = d.tag === undefined ? (was?.tag ?? null) : null0(d.tag);
    const time = d.time === undefined ? (was?.time ?? null) : d.time;
    const leaveDays = tag && isLeaveTag(tag) ? (LEAVE_DAYS[tag] ?? 1) : null;
    return {
      date,
      endDate: endDate && endDate !== date ? endDate : null,
      tag,
      time: leaveDays ? null : time,
      alarm:
        d.alarm === undefined
          ? time
            ? (was?.alarm ?? null)
            : null
          : time
            ? d.alarm
            : null,
      leaveDays,
    };
  }

  private async canTouch(u: AuthUser, e: OfficeEvent) {
    if (e.by === u.id || e.assigneeIds.includes(u.id)) return;
    if (!e.isPrivate && !isLeaveTag(e.tag)) return;
    if (await this.people.exec(u)) return;
    throw new ForbiddenException(
      '만든 사람과 담당자, 대표 · 총괄만 고칠 수 있어요.',
    );
  }

  async addEvent(u: AuthUser, d: EventSaveDto) {
    const title = d.title?.trim();
    if (!title) throw new BadRequestException('일정 제목을 적어 주세요.');
    const v = this.eventData(d);
    const assigneeIds = await this.mustUsers(d.assigneeIds ?? []);
    if (!d.allStaff && !assigneeIds.length)
      throw new BadRequestException('담당을 한 명 이상 골라 주세요.');
    await this.mustProject(d.projectId);
    let repeat = d.repeat ?? null;
    let repeatUntil = d.repeatUntil ?? null;
    if (repeat) {
      if (v.endDate)
        throw new BadRequestException('기간 일정은 반복할 수 없어요.');
      const max = addMonths(v.date, OFFICE_REPEAT_MAX_MONTHS);
      if (!repeatUntil || repeatUntil > max) repeatUntil = max;
      if (repeatUntil < v.date)
        throw new BadRequestException(
          '반복 끝나는 날이 시작하는 날보다 빨라요.',
        );
    } else {
      repeat = null;
      repeatUntil = null;
    }
    const data = {
      title,
      date: day(v.date),
      endDate: dayOrNull(v.endDate),
      time: v.time,
      alarm: v.alarm,
      assigneeIds,
      allStaff: d.allStaff ?? false,
      tag: v.tag,
      leaveDays: v.leaveDays,
      memo: null0(d.memo),
      projectId: d.projectId ?? null,
      place: null0(d.place),
      repeat,
      repeatUntil: dayOrNull(repeatUntil),
      isPrivate: d.isPrivate ?? false,
      by: u.id,
    } satisfies Prisma.OfficeEventUncheckedCreateInput;

    // 대표 · 총괄이 아닌 사람의 연차는 승인을 거친다 (직원 승인 요청이 켜져 있을 때)
    if (
      v.leaveDays &&
      !(await this.people.exec(u)) &&
      (await this.people.setting(REQUESTS_ON_KEY, true))
    ) {
      const days =
        v.endDate && v.endDate !== v.date ? `${v.date} ~ ${v.endDate}` : v.date;
      await this.approvals.request({
        kind: LEAVE_APPROVAL,
        title: `연차 요청 · ${u.name} · ${days}`,
        payload: {
          kind: 'leave',
          date: v.date,
          item: title,
          days: v.leaveDays,
          event: { ...data, date: v.date, endDate: v.endDate, repeatUntil },
        },
        refType: 'OfficeEvent',
        requestedBy: u.id,
      });
      return { pending: true };
    }

    const e = await this.prisma.officeEvent.create({ data });
    await this.audit.log({
      actor: u,
      action: 'office.event.create',
      target: 'OfficeEvent',
      targetId: e.id,
    });
    return { id: e.id };
  }

  async editEvent(u: AuthUser, id: string, d: EventSaveDto) {
    const e = await this.prisma.officeEvent.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('일정을 찾지 못했어요.');
    await this.canTouch(u, e);
    const v = this.eventData(d, e);
    if (v.leaveDays && !isLeaveTag(e.tag) && !(await this.people.exec(u)))
      throw new BadRequestException(
        '연차는 새로 등록해 주세요. 승인을 거쳐 달력에 들어가요.',
      );
    if (e.repeat && v.endDate)
      throw new BadRequestException('반복 일정은 기간으로 바꿀 수 없어요.');
    const assigneeIds =
      d.assigneeIds === undefined
        ? undefined
        : await this.mustUsers(d.assigneeIds);
    const allStaff = d.allStaff ?? e.allStaff;
    if (!allStaff && (assigneeIds ?? e.assigneeIds).length === 0)
      throw new BadRequestException('담당을 한 명 이상 골라 주세요.');
    if (d.projectId !== undefined) await this.mustProject(d.projectId);
    // 반복 일정을 옮기면 끝나는 날도 같이 민다
    let repeatUntil: Date | null | undefined;
    if (d.repeatUntil !== undefined) repeatUntil = dayOrNull(d.repeatUntil);
    else if (e.repeat && e.repeatUntil && d.date && d.date !== iso(e.date))
      repeatUntil = new Date(
        e.repeatUntil.getTime() + (day(d.date).getTime() - e.date.getTime()),
      );
    await this.prisma.officeEvent.update({
      where: { id },
      data: {
        title: d.title?.trim() || undefined,
        date: day(v.date),
        endDate: dayOrNull(v.endDate),
        time: v.time,
        alarm: v.alarm,
        assigneeIds,
        allStaff,
        tag: v.tag,
        leaveDays: v.leaveDays,
        memo: d.memo === undefined ? undefined : null0(d.memo),
        projectId: d.projectId === undefined ? undefined : d.projectId,
        place: d.place === undefined ? undefined : null0(d.place),
        repeat: d.repeat === undefined ? undefined : d.repeat,
        repeatUntil,
        isPrivate: d.isPrivate,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'office.event.update',
      target: 'OfficeEvent',
      targetId: id,
    });
    return { id };
  }

  async removeEvent(u: AuthUser, id: string) {
    const e = await this.prisma.officeEvent.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('일정을 찾지 못했어요.');
    await this.canTouch(u, e);
    await this.prisma.officeEvent.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'office.event.delete',
      target: 'OfficeEvent',
      targetId: id,
    });
    return { ok: true };
  }

  /* ───────── 할 일 ───────── */

  /** 볼 수 있는 할 일: 전체 공유 · (대표 · 총괄이면) 대표 · 총괄만 · 내가 만들었거나 담당인 것 */
  private todoScope(u: AuthUser, exec: boolean): Prisma.OfficeTodoWhereInput {
    return {
      OR: [
        { visibility: 'ALL' },
        ...(exec ? [{ visibility: 'EXEC' }] : []),
        { by: u.id },
        { assigneeIds: { has: u.id } },
      ],
    };
  }

  private todoView(t: OfficeTodo) {
    return {
      id: t.id,
      title: t.title,
      detail: t.detail,
      startDate: t.startDate ? iso(t.startDate) : null,
      dueDate: t.dueDate ? iso(t.dueDate) : null,
      dueTime: t.dueTime,
      assigneeIds: t.assigneeIds,
      tag: t.tag,
      visibility: t.visibility,
      important: t.important,
      doneAt: t.doneAt?.toISOString() ?? null,
      by: t.by,
      createdAt: t.createdAt.toISOString(),
    };
  }

  async todos(u: AuthUser) {
    const exec = await this.people.exec(u);
    const rows = await this.prisma.officeTodo.findMany({
      where: {
        AND: [
          this.todoScope(u, exec),
          {
            OR: [
              { doneAt: null },
              {
                doneAt: { gte: new Date(Date.now() - DONE_KEEP_DAYS * DAY_MS) },
              },
            ],
          },
        ],
      },
      orderBy: [
        { dueDate: { sort: 'asc', nulls: 'last' } },
        { createdAt: 'asc' },
      ],
      take: 1000,
    });
    return {
      today: kstToday(),
      todos: rows.map((t) => this.todoView(t)),
      checks: await this.checks(u, exec),
    };
  }

  private todoDates(
    d: TodoSaveDto,
    was?: OfficeTodo,
  ): { startDate: string | null; dueDate: string | null } {
    const startDate =
      d.startDate === undefined
        ? was?.startDate
          ? iso(was.startDate)
          : null
        : d.startDate;
    const dueDate =
      d.dueDate === undefined
        ? was?.dueDate
          ? iso(was.dueDate)
          : null
        : d.dueDate;
    if (startDate && !dueDate)
      throw new BadRequestException('기간을 쓰려면 마감 날짜를 골라 주세요.');
    if (startDate && dueDate && dueDate < startDate)
      throw new BadRequestException('마감이 시작하는 날보다 빨라요.');
    return { startDate, dueDate };
  }

  /** 현장 체크리스트 항목 (board 묶음의 ProjectCheck). 공개 범위는 할 일과 같다 */
  private async checks(u: AuthUser, exec: boolean) {
    const rows = await this.prisma.projectCheck.findMany({
      where: {
        AND: [
          {
            OR: [
              { visibility: 'ALL' },
              ...(exec ? [{ visibility: 'EXEC' }] : []),
              { by: u.id },
              { assigneeIds: { has: u.id } },
            ],
          },
          {
            OR: [
              { doneAt: null },
              {
                doneAt: {
                  gte: new Date(Date.now() - DONE_KEEP_DAYS * DAY_MS),
                },
              },
            ],
          },
        ],
      },
      orderBy: [{ projectId: 'asc' }, { sort: 'asc' }],
      take: 2000,
    });
    if (!rows.length) return [];
    const pids = [...new Set(rows.map((c) => c.projectId))];
    const [ps, ts] = await Promise.all([
      this.prisma.project.findMany({
        where: { id: { in: pids }, deletedAt: null },
        select: { id: true, name: true, alias: true },
      }),
      this.prisma.scheduleTask.findMany({
        where: {
          id: {
            in: rows.map((c) => c.dueTaskId).filter((x): x is string => !!x),
          },
        },
        select: { id: true, name: true, startDate: true, endDate: true },
      }),
    ]);
    const pm = new Map(ps.map((p) => [p.id, p.alias || p.name]));
    const tm = new Map(ts.map((t) => [t.id, t]));
    return rows
      .filter((c) => pm.has(c.projectId))
      .map((c) =>
        toOfficeCheck(
          c,
          c.dueTaskId ? tm.get(c.dueTaskId) : null,
          pm.get(c.projectId),
        ),
      );
  }

  async addTodo(u: AuthUser, d: TodoSaveDto) {
    const title = d.title?.trim();
    if (!title) throw new BadRequestException('할 일 제목을 적어 주세요.');
    const { startDate, dueDate } = this.todoDates(d);
    if (d.projectId)
      return this.addCheck(u, d.projectId, title, d, startDate, dueDate);
    const t = await this.prisma.officeTodo.create({
      data: {
        title,
        detail: null0(d.detail),
        startDate: dayOrNull(startDate),
        dueDate: dayOrNull(dueDate),
        dueTime: dueDate ? (d.dueTime ?? null) : null,
        assigneeIds: await this.mustUsers(d.assigneeIds ?? []),
        tag: null0(d.tag),
        visibility: d.visibility ?? 'ALL',
        important: d.important ?? false,
        doneAt: d.done ? new Date() : null,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'office.todo.create',
      target: 'OfficeTodo',
      targetId: t.id,
    });
    return { id: t.id, kind: 'todo' as const };
  }

  /** 현장을 고른 할 일은 그 현장 체크리스트 항목(ProjectCheck)이 된다 */
  private async addCheck(
    u: AuthUser,
    projectId: string,
    title: string,
    d: TodoSaveDto,
    startDate: string | null,
    dueDate: string | null,
  ) {
    await this.mustProject(projectId);
    const last = await this.prisma.projectCheck.aggregate({
      where: { projectId },
      _max: { sort: true },
    });
    const c = await this.prisma.projectCheck.create({
      data: {
        projectId,
        title,
        detail: null0(d.detail),
        startDate: dayOrNull(startDate),
        dueDate: dayOrNull(dueDate),
        dueTime: dueDate ? (d.dueTime ?? null) : null,
        assigneeIds: await this.mustUsers(d.assigneeIds ?? []),
        tag: null0(d.tag),
        visibility: d.visibility ?? 'ALL',
        important: d.important ?? false,
        by: u.id,
        sort: (last._max.sort ?? -1) + 1,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'check.create',
      target: 'ProjectCheck',
      targetId: c.id,
    });
    return { id: c.id, kind: 'check' as const };
  }

  private async todo(u: AuthUser, id: string) {
    const exec = await this.people.exec(u);
    const t = await this.prisma.officeTodo.findFirst({
      where: { id, ...this.todoScope(u, exec) },
    });
    if (!t) throw new NotFoundException('할 일을 찾지 못했어요.');
    return t;
  }

  async editTodo(u: AuthUser, id: string, d: TodoSaveDto) {
    const t = await this.todo(u, id);
    const { startDate, dueDate } = this.todoDates(d, t);
    await this.prisma.officeTodo.update({
      where: { id },
      data: {
        title: d.title?.trim() || undefined,
        detail: d.detail === undefined ? undefined : null0(d.detail),
        startDate: dayOrNull(startDate),
        dueDate: dayOrNull(dueDate),
        dueTime: !dueDate
          ? null
          : d.dueTime === undefined
            ? undefined
            : d.dueTime,
        assigneeIds:
          d.assigneeIds === undefined
            ? undefined
            : await this.mustUsers(d.assigneeIds),
        tag: d.tag === undefined ? undefined : null0(d.tag),
        visibility: d.visibility,
        important: d.important,
        doneAt:
          d.done === undefined
            ? undefined
            : d.done
              ? (t.doneAt ?? new Date())
              : null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'office.todo.update',
      target: 'OfficeTodo',
      targetId: id,
    });
    return { id };
  }

  async removeTodo(u: AuthUser, id: string) {
    const t = await this.todo(u, id);
    if (t.by && t.by !== u.id && !(await this.people.exec(u)))
      throw new ForbiddenException('만든 사람과 대표 · 총괄만 지울 수 있어요.');
    await this.prisma.officeTodo.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'office.todo.delete',
      target: 'OfficeTodo',
      targetId: id,
    });
    return { ok: true };
  }
}
