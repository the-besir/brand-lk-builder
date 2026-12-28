import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  ADMIN_MENUS,
  LEAD_STATUS,
  PROJECT_STATES,
  USER_KINDS,
  milestoneState,
  projectState,
  type AdminMenuKey,
} from '@the-besir/shared';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { ChecklistService } from '../board/checklist.service';
import { OfficeService } from '../office/office.service';
import { day, iso, isBoss } from '../work-lib';
import { addDays, kday, weeks, type Topic } from './assistant-lib';
import { AssistantEstimates } from './assistant-estimate';

const DONE_STATUS = ['COMPLETED', 'AFTER_SERVICE'] as const;
const MILESTONE_LABEL = {
  PAID: '완납',
  OVERDUE: '기한 지남',
  PARTIAL: '일부 입금',
  DUE: '받을 예정',
} as const;

const can = (u: AuthUser, ...menus: AdminMenuKey[]) =>
  menus.some((m) => (u.access[m] ?? 'NONE') !== 'NONE');
const cut = (s: string | null | undefined, n: number) =>
  s ? (s.length > n ? s.slice(0, n) : s) : undefined;

/**
 * AI 비서에게 넘길 회사 자료. 질문에 맞는 묶음만, 그 사람이 볼 수 있는 것만 짧은 JSON 으로 만든다.
 * 전화번호 · 출입 번호 · 계좌 같은 암호화 칸은 읽지 않는다. 금액은 원가 권한(canSeeCost)이 있을 때만.
 */
@Injectable()
export class AssistantContext {
  constructor(
    private readonly prisma: PrismaService,
    private readonly office: OfficeService,
    private readonly checklist: ChecklistService,
    private readonly estimates: AssistantEstimates,
  ) {}

  async build(
    u: AuthUser,
    topics: Set<Topic>,
    today: string,
    q: { path?: string; text: string; question: string } = {
      text: '',
      question: '',
    },
  ) {
    const w = weeks(today);
    const proj = can(u, 'proj');
    const sched = can(u, 'proj', 'sched');
    const off = can(u, 'office');
    const checks = can(u, 'office', 'proj');
    const lead = can(u, 'lead');
    const money = u.canSeeCost;
    const hidden: string[] = [];
    const want = (t: Topic, ok: boolean, label: string) => {
      if (!topics.has(t)) return false;
      if (!ok) hidden.push(label);
      return ok;
    };

    const out: Record<string, unknown> = {
      me: await this.me(u),
      today,
      todayLabel: kday(today),
      thisWeek: `${kday(w.thisFrom)} ~ ${kday(w.thisTo)}`,
      nextWeek: `${kday(w.nextFrom)} ~ ${kday(w.nextTo)}`,
      // 날짜 바꾸기용: 앞으로 2주의 날짜와 요일
      days: Array.from({ length: 14 }, (_, i) => {
        const d = addDays(today, i);
        return `${d} ${kday(d).slice(-2, -1)}`;
      }),
      summary: await this.summary(u, today, w, {
        proj,
        sched,
        off,
        checks,
        lead,
        money,
      }),
    };

    const jobs: Promise<void>[] = [];
    const put = (k: string, p: Promise<unknown>) =>
      jobs.push(p.then((v) => void (out[k] = v)));
    if (want('project', proj, '현장(프로젝트) 목록'))
      put('projects', this.projects());
    if (want('sched', sched, '현장 공정 일정'))
      put('siteTasks', this.siteTasks(w.thisFrom, w.nextTo));
    if (want('finish', proj, '마감재'))
      put('finishesNotConfirmed', this.finishes());
    if (want('check', checks, '체크리스트'))
      put('openChecklist', this.checks(u));
    if (want('office', off, '사무실 일정 · 할 일')) {
      put('officeEvents', this.events(u, w.thisFrom, w.nextTo));
      put('myTodos', this.todos(u));
    } else if (topics.has('check') && off) put('myTodos', this.todos(u));
    if (want('pay', money, '수금 · 지출 금액')) {
      put('payments', this.payments(today));
      put('unpaidExpenses', this.expenses());
    }
    if (want('lead', lead, '문의 · 상담')) put('leads', this.leads(today));
    if (topics.has('act')) put('staff', this.staff());
    if (want('est', can(u, 'studio'), '견적'))
      jobs.push(
        this.estimates.context(u, q).then((v) => void Object.assign(out, v)),
      );
    await Promise.all(jobs);
    if (hidden.length) out.hidden = hidden;
    return out;
  }

  /* ───────── 나 · 요약 ───────── */

  private async me(u: AuthUser) {
    const p = await this.prisma.staffProfile.findUnique({
      where: { userId: u.id },
      select: { jobRole: true, orgRole: true },
    });
    const menus = (Object.keys(ADMIN_MENUS) as AdminMenuKey[])
      .filter((k) => can(u, k))
      .map(
        (k) =>
          `${ADMIN_MENUS[k].label}${u.access[k] === 'WRITE' ? '(쓰기)' : '(보기)'}`,
      );
    return {
      id: u.id,
      name: u.name,
      role: USER_KINDS[u.kind],
      jobRole: p?.jobRole ?? undefined,
      canSeeMoney: u.canSeeCost,
      menus: menus.join(', '),
    };
  }

  private async summary(
    u: AuthUser,
    today: string,
    w: ReturnType<typeof weeks>,
    ok: Record<'proj' | 'sched' | 'off' | 'checks' | 'lead' | 'money', boolean>,
  ) {
    const s: Record<string, number> = {};
    const jobs: Promise<void>[] = [];
    const count = (k: string, p: Promise<number>) =>
      jobs.push(p.then((n) => void (s[k] = n)));
    const live: Prisma.ProjectWhereInput = {
      deletedAt: null,
      status: { notIn: [...DONE_STATUS] },
    };
    if (ok.proj) {
      count(
        '진행중 현장',
        this.prisma.project.count({
          where: {
            deletedAt: null,
            status: { in: ['STARTED', 'IN_PROGRESS'] },
          },
        }),
      );
      count(
        '예정 현장',
        this.prisma.project.count({
          where: { deletedAt: null, status: 'CONTRACTED' },
        }),
      );
      count(
        '미확정 마감재',
        this.prisma.finishSelection.count({
          where: { status: 'CANDIDATE', project: live },
        }),
      );
    }
    if (ok.sched)
      count(
        '이번 주 공정',
        this.prisma.scheduleTask.count({
          where: {
            done: false,
            startDate: { lte: day(w.thisTo) },
            endDate: { gte: day(w.thisFrom) },
            project: { deletedAt: null },
          },
        }),
      );
    if (ok.checks)
      count(
        '안 끝난 체크리스트',
        this.prisma.projectCheck.count({
          where: { doneAt: null, ...(await this.checkScope(u)) },
        }),
      );
    if (ok.off)
      count(
        '내 할 일',
        this.prisma.officeTodo.count({
          where: {
            doneAt: null,
            OR: [{ assigneeIds: { has: u.id } }, { by: u.id }],
          },
        }),
      );
    if (ok.lead)
      count('신규 문의', this.prisma.lead.count({ where: { status: 'NEW' } }));
    if (ok.money)
      jobs.push(
        this.milestones(today, today).then(
          (ms) =>
            void (s['기한 지난 수금 회차'] = ms.filter(
              (m) => m.state === 'OVERDUE',
            ).length),
        ),
      );
    await Promise.all(jobs);
    return s;
  }

  /** 체크리스트 공개 범위 (ChecklistService 와 같은 규칙) */
  private async checkScope(
    u: AuthUser,
  ): Promise<Prisma.ProjectCheckWhereInput> {
    const p = isBoss(u)
      ? null
      : await this.prisma.staffProfile.findUnique({
          where: { userId: u.id },
          select: { orgRole: true },
        });
    const exec = isBoss(u) || p?.orgRole === 'OWNER' || p?.orgRole === 'GM';
    return {
      OR: [
        { visibility: 'ALL' },
        ...(exec ? [{ visibility: 'EXEC' }] : []),
        { by: u.id },
        { assigneeIds: { has: u.id } },
      ],
    };
  }

  private async names(ids: string[]) {
    const uniq = [...new Set(ids.filter(Boolean))];
    if (!uniq.length) return new Map<string, string>();
    const us = await this.prisma.user.findMany({
      where: { id: { in: uniq } },
      select: { id: true, name: true },
    });
    return new Map(us.map((x) => [x.id, x.name]));
  }

  /* ───────── 묶음 ───────── */

  private async projects() {
    const since = new Date(Date.now() - 60 * 86_400_000);
    const ps = await this.prisma.project.findMany({
      where: {
        deletedAt: null,
        OR: [
          { status: { notIn: [...DONE_STATUS] } },
          { updatedAt: { gte: since } },
        ],
      },
      orderBy: [{ startDate: { sort: 'asc', nulls: 'last' } }],
      take: 80,
      select: {
        id: true,
        name: true,
        alias: true,
        status: true,
        startDate: true,
        endDate: true,
        managerIds: true,
        managerId: true,
        situationMemo: true,
      },
    });
    const nm = await this.names(
      ps.flatMap((p) => [...p.managerIds, p.managerId ?? '']),
    );
    return ps.map((p) => {
      const mids = p.managerIds.length
        ? p.managerIds
        : p.managerId
          ? [p.managerId]
          : [];
      return {
        id: p.id,
        name: p.alias || p.name,
        ...(p.alias ? { fullName: p.name } : {}),
        state: PROJECT_STATES[projectState(p.status)].label,
        period:
          p.startDate || p.endDate
            ? `${kday(iso(p.startDate))} ~ ${kday(iso(p.endDate))}`
            : undefined,
        managers: mids.map((x) => nm.get(x)).filter(Boolean),
        now: cut(p.situationMemo, 60),
      };
    });
  }

  private async siteTasks(from: string, to: string) {
    const ts = await this.prisma.scheduleTask.findMany({
      where: {
        done: false,
        startDate: { lte: day(to) },
        endDate: { gte: day(from) },
        project: { deletedAt: null },
      },
      orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
      take: 150,
      select: {
        id: true,
        name: true,
        trade: true,
        startDate: true,
        endDate: true,
        vendor: true,
        project: { select: { name: true, alias: true } },
      },
    });
    const ex = ts.length
      ? await this.prisma.boardTaskExtra.findMany({
          where: { taskId: { in: ts.map((t) => t.id) } },
          select: {
            taskId: true,
            startTime: true,
            confirmed: true,
            tentative: true,
          },
        })
      : [];
    const em = new Map(ex.map((e) => [e.taskId, e]));
    return ts.map((t) => {
      const e = em.get(t.id);
      return {
        project: t.project.alias || t.project.name,
        task: t.name === t.trade ? t.name : `${t.trade} · ${t.name}`,
        from: kday(iso(t.startDate)),
        to: kday(iso(t.endDate)),
        time: e?.startTime ?? undefined,
        vendor: t.vendor ?? undefined,
        mark: e?.confirmed ? '확정' : e?.tentative ? '가예약' : undefined,
      };
    });
  }

  private async finishes() {
    const fs = await this.prisma.finishSelection.findMany({
      where: {
        status: 'CANDIDATE',
        project: { deletedAt: null, status: { notIn: [...DONE_STATUS] } },
      },
      orderBy: [{ projectId: 'asc' }, { sort: 'asc' }],
      take: 400,
      select: {
        projectId: true,
        space: true,
        category: true,
        name: true,
        project: { select: { name: true, alias: true } },
      },
    });
    const by = new Map<
      string,
      { projectId: string; project: string; count: number; items: string[] }
    >();
    for (const f of fs) {
      const g = by.get(f.projectId) ?? {
        projectId: f.projectId,
        project: f.project.alias || f.project.name,
        count: 0,
        items: [],
      };
      g.count += 1;
      if (g.items.length < 8)
        g.items.push(`${f.space} · ${f.category} · ${f.name}`);
      by.set(f.projectId, g);
    }
    return [...by.values()].sort((a, b) => b.count - a.count);
  }

  private async checks(u: AuthUser) {
    const r = await this.checklist.listAll(u);
    const pm = new Map(r.projects.map((p) => [p.id, p.alias || p.name]));
    return r.items
      .filter((c) => !c.doneAt)
      .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))
      .slice(0, 60)
      .map((c) => ({
        id: c.id,
        project: pm.get(c.projectId),
        projectId: c.projectId,
        text: cut(c.text, 80),
        due: c.due ? kday(c.due) : undefined,
        overdue: c.due && c.due < this.today() ? true : undefined,
        who: c.assignees.length ? c.assignees.join(', ') : undefined,
        mine: c.assigneeIds.includes(u.id) || undefined,
      }));
  }

  private today() {
    return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  }

  private async events(u: AuthUser, from: string, to: string) {
    const es = (await this.office.expand(u, from, to)).slice(0, 80);
    const nm = await this.names(es.flatMap((e) => e.assigneeIds));
    const pids = [...new Set(es.map((e) => e.projectId).filter(Boolean))];
    const ps = pids.length
      ? await this.prisma.project.findMany({
          where: { id: { in: pids as string[] } },
          select: { id: true, name: true, alias: true },
        })
      : [];
    const pm = new Map(ps.map((p) => [p.id, p.alias || p.name]));
    return es.map((e) => ({
      date: e.endDate ? `${kday(e.date)} ~ ${kday(e.endDate)}` : kday(e.date),
      time: e.time ?? '종일',
      title: e.title,
      tag: e.tag ?? undefined,
      who: e.allStaff
        ? '전 직원'
        : e.assigneeIds
            .map((x) => nm.get(x))
            .filter(Boolean)
            .join(', '),
      place: e.place ?? undefined,
      project: e.projectId ? pm.get(e.projectId) : undefined,
      mine:
        e.allStaff || e.assigneeIds.includes(u.id) || e.by === u.id
          ? true
          : undefined,
    }));
  }

  private async todos(u: AuthUser) {
    const ts = await this.prisma.officeTodo.findMany({
      where: {
        doneAt: null,
        OR: [{ assigneeIds: { has: u.id } }, { by: u.id }],
      },
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }],
      take: 40,
      select: { title: true, dueDate: true, dueTime: true, important: true },
    });
    return ts.map((t) => ({
      title: cut(t.title, 80),
      due: t.dueDate
        ? `${kday(iso(t.dueDate))}${t.dueTime ? ` ${t.dueTime}` : ''}`
        : undefined,
      important: t.important || undefined,
    }));
  }

  private async milestones(today: string, until: string) {
    const ms = await this.prisma.paymentMilestone.findMany({
      where: {
        dueDate: { lte: day(until) },
        project: { deletedAt: null },
      },
      orderBy: { dueDate: 'asc' },
      take: 300,
      select: {
        label: true,
        amount: true,
        dueDate: true,
        payments: { select: { amount: true } },
        project: { select: { name: true, alias: true } },
      },
    });
    return ms
      .map((m) => {
        const paid = m.payments.reduce((a, x) => a + x.amount, 0);
        return {
          project: m.project.alias || m.project.name,
          label: m.label,
          amount: m.amount,
          paid,
          due: iso(m.dueDate),
          state: milestoneState(
            { amount: m.amount, paid, dueDate: iso(m.dueDate) },
            today,
          ),
        };
      })
      .filter((m) => m.state !== 'PAID' && m.amount > 0);
  }

  /** 2주 안 받을 돈 + 기한 지난 회차 */
  private async payments(today: string) {
    const ms = await this.milestones(today, addDays(today, 14));
    return ms.slice(0, 40).map((m) => ({
      project: m.project,
      label: m.label,
      left: m.amount - m.paid,
      due: kday(m.due),
      state: MILESTONE_LABEL[m.state],
    }));
  }

  /** 줄 돈: 발주 완료 · 입고했고 아직 결제 안 한 지출 */
  private async expenses() {
    const es = await this.prisma.expense.findMany({
      where: {
        status: { in: ['ORDERED', 'RECEIVED'] },
        OR: [{ projectId: null }, { project: { deletedAt: null } }],
      },
      orderBy: [{ payDue: { sort: 'asc', nulls: 'last' } }, { date: 'asc' }],
      take: 30,
      select: {
        item: true,
        amount: true,
        payDue: true,
        date: true,
        vendor: { select: { name: true } },
        project: { select: { name: true, alias: true } },
      },
    });
    return es.map((e) => ({
      project: e.project ? e.project.alias || e.project.name : '사무실',
      item: cut(e.item, 40),
      vendor: e.vendor?.name,
      amount: e.amount,
      payDue: e.payDue ? kday(iso(e.payDue)) : undefined,
    }));
  }

  private async leads(today: string) {
    const [fresh, soon] = await Promise.all([
      this.prisma.lead.findMany({
        where: { status: 'NEW' },
        orderBy: { receivedAt: 'desc' },
        take: 20,
        select: {
          name: true,
          source: true,
          receivedAt: true,
          siteName: true,
          areaPyeong: true,
          managerId: true,
        },
      }),
      this.prisma.lead.findMany({
        where: {
          appointmentAt: {
            gte: day(today),
            lt: day(addDays(today, 14)),
          },
        },
        orderBy: { appointmentAt: 'asc' },
        take: 20,
        select: {
          name: true,
          status: true,
          appointmentAt: true,
          siteName: true,
        },
      }),
    ]);
    const nm = await this.names(fresh.map((l) => l.managerId ?? ''));
    const kst = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString();
    return {
      newInquiries: fresh.map((l) => ({
        name: l.name,
        source: l.source,
        received: kday(iso(l.receivedAt)),
        site: l.siteName ?? undefined,
        pyeong: l.areaPyeong ?? undefined,
        manager: l.managerId ? nm.get(l.managerId) : '미배정',
      })),
      appointments: soon.map((l) => ({
        name: l.name,
        status: LEAD_STATUS[l.status],
        at: l.appointmentAt
          ? `${kday(kst(l.appointmentAt))} ${kst(l.appointmentAt).slice(11, 16)}`
          : undefined,
        site: l.siteName ?? undefined,
      })),
    };
  }

  /** 등록 제안에 쓸 직원 id */
  private async staff() {
    const us = await this.prisma.user.findMany({
      where: { kind: { in: ['ADMIN', 'STAFF'] }, active: true },
      orderBy: { createdAt: 'asc' },
      take: 80,
      select: { id: true, name: true },
    });
    return us;
  }
}
