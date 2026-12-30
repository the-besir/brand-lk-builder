import { Injectable } from '@nestjs/common';
import { milestoneState } from '@the-besir/shared';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const ACTIVE = ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] as const;
const DAY = 86_400_000;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: string) => new Date(`${v}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (v: string, n: number) =>
  new Date(Date.parse(`${v}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * 대시보드 (메뉴 dash, 콘솔 사용자 누구나). 묶음마다 그 메뉴 권한이 있을 때만 채우고, 없으면 null.
 * - 현장 · 공정 · 마감재: proj / 상담 일정 · 영업: lead / 받을 돈 · 이번 달 입금: fin(원가 열람) / 발주 요청: exp / 승인 대기: approvals
 * 기간은 KST. '이번 주'는 오늘부터 7일.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async get(u: AuthUser) {
    const can = (m: string) => (u.access[m] ?? 'NONE') !== 'NONE';
    const canFin = can('fin') && u.canSeeCost;
    const today = kstToday();
    const weekEnd = addDays(today, 6);
    const monthStart = `${today.slice(0, 7)}-01`;

    const [projects, leads, money, expenses, approvals, as] = await Promise.all(
      [
        can('proj') || can('sched')
          ? this.projects(today, weekEnd, canFin)
          : null,
        can('lead') ? this.leads(today, monthStart) : null,
        canFin ? this.money(today, monthStart) : null,
        can('exp') ? this.expenses(u) : null,
        // 승인함 메뉴를 뺀 뒤로는 사무실 > 직원 승인에서 처리할 직원 요청만 센다
        can('office')
          ? this.prisma.approval.count({
              where: { status: 'PENDING', kind: { startsWith: 'office.' } },
            })
          : null,
        can('as') ? this.as() : null,
      ],
    );
    return { today, weekEnd, projects, leads, money, expenses, approvals, as };
  }

  /** 처리 안 된 A/S (접수 · 방문 예정), 방문 일시 빠른 순 */
  private async as() {
    const rows = await this.prisma.asTicket.findMany({
      where: { status: { in: ['RECEIVED', 'SCHEDULED'] } },
      orderBy: [
        { visitAt: { sort: 'asc', nulls: 'first' } },
        { createdAt: 'asc' },
      ],
      take: 30,
      select: {
        id: true,
        no: true,
        title: true,
        trade: true,
        status: true,
        visitAt: true,
        source: true,
        createdAt: true,
        project: { select: { id: true, name: true } },
        vendor: { select: { name: true } },
      },
    });
    return rows;
  }

  /** 진행 현장 표 · 이번 주 공정 · 늦어진 공정 · 손님 확정 기다리는 마감재 */
  private async projects(today: string, weekEnd: string, canFin: boolean) {
    const rows = await this.prisma.project.findMany({
      where: { deletedAt: null, status: { in: [...ACTIVE] } },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        name: true,
        status: true,
        startDate: true,
        endDate: true,
        contractAmount: true,
        manager: { select: { name: true } },
        tasks: {
          select: {
            id: true,
            trade: true,
            name: true,
            startDate: true,
            endDate: true,
            done: true,
            vendor: true,
          },
          orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
        },
        finishes: { where: { status: 'CANDIDATE' }, select: { id: true } },
        payments: canFin ? { select: { amount: true } } : false,
        shareOn: true,
      },
    });
    const week: unknown[] = [];
    const late: unknown[] = [];
    const list = rows.map((p) => {
      const tasks = p.tasks.map((t) => ({
        ...t,
        startDate: iso(t.startDate)!,
        endDate: iso(t.endDate)!,
      }));
      for (const t of tasks) {
        if (t.done) continue;
        const ref = { projectId: p.id, projectName: p.name };
        if (t.endDate < today) late.push({ ...t, ...ref });
        else if (t.startDate <= weekEnd) week.push({ ...t, ...ref });
      }
      const paid = canFin
        ? (p.payments as { amount: number }[]).reduce((a, x) => a + x.amount, 0)
        : null;
      return {
        id: p.id,
        name: p.name,
        status: p.status,
        startDate: iso(p.startDate),
        endDate: iso(p.endDate),
        managerName: p.manager?.name ?? null,
        tasksTotal: tasks.length,
        tasksDone: tasks.filter((t) => t.done).length,
        now: tasks
          .filter((t) => !t.done && t.startDate <= today && today <= t.endDate)
          .map((t) => t.name),
        lastTaskEnd: tasks.length
          ? tasks.reduce((a, t) => (t.endDate > a ? t.endDate : a), '')
          : null,
        finishWaiting: p.finishes.length,
        shareOn: p.shareOn,
        ...(canFin
          ? {
              contractAmount: p.contractAmount,
              paid,
            }
          : {}),
      };
    });
    const byStart = (a: { startDate: string }, b: { startDate: string }) =>
      a.startDate.localeCompare(b.startDate);
    return {
      list,
      week: (week as { startDate: string }[]).sort(byStart),
      late: (late as { startDate: string }[]).sort(byStart),
    };
  }

  /** 이번 주 상담 · 실측 약속, 이번 달 문의, 단계별 문의 수 */
  private async leads(today: string, monthStart: string) {
    const [appts, month, groups] = await Promise.all([
      this.prisma.leadLog.findMany({
        where: {
          done: false,
          scheduledAt: {
            gte: new Date(day(today).getTime() - 9 * 3600_000),
            lt: new Date(day(addDays(today, 7)).getTime() - 9 * 3600_000),
          },
        },
        orderBy: { scheduledAt: 'asc' },
        take: 30,
        select: {
          id: true,
          kind: true,
          content: true,
          scheduledAt: true,
          lead: { select: { id: true, name: true, siteName: true } },
        },
      }),
      this.prisma.lead.count({
        where: { receivedAt: { gte: day(monthStart) } },
      }),
      this.prisma.lead.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return {
      appointments: appts,
      thisMonth: month,
      pipeline: Object.fromEntries(
        groups.map((g) => [g.status, g._count._all]),
      ) as Record<string, number>,
    };
  }

  /** 이번 달 입금 · 미수 · 연체와 2주 안 받을 돈 */
  private async money(today: string, monthStart: string) {
    const [monthPaid, ms] = await Promise.all([
      this.prisma.payment.aggregate({
        where: { paidAt: { gte: day(monthStart) } },
        _sum: { amount: true },
      }),
      this.prisma.paymentMilestone.findMany({
        where: { project: { status: { in: [...ACTIVE, 'COMPLETED'] } } },
        select: {
          id: true,
          label: true,
          amount: true,
          dueDate: true,
          project: { select: { id: true, name: true } },
          payments: { select: { amount: true } },
        },
      }),
    ]);
    const soon = addDays(today, 14);
    let overdue = 0;
    let outstanding = 0;
    const dues: unknown[] = [];
    for (const m of ms) {
      const paid = m.payments.reduce((a, x) => a + x.amount, 0);
      const left = Math.max(0, m.amount - paid);
      if (!left) continue;
      outstanding += left;
      const due = iso(m.dueDate);
      const state = milestoneState(
        { amount: m.amount, paid, dueDate: due },
        today,
      );
      if (state === 'OVERDUE') overdue += left;
      if (due && due <= soon)
        dues.push({
          id: m.id,
          label: m.label,
          dueDate: due,
          left,
          state,
          projectId: m.project.id,
          projectName: m.project.name,
        });
    }
    return {
      monthPaid: monthPaid._sum.amount ?? 0,
      outstanding,
      overdue,
      dues: (dues as { dueDate: string }[]).sort((a, b) =>
        a.dueDate.localeCompare(b.dueDate),
      ),
    };
  }

  /** 처리 기다리는 발주 요청 (금액은 지출 규칙대로) */
  private async expenses(u: AuthUser) {
    const rows = await this.prisma.expense.findMany({
      where: { status: 'REQUESTED' },
      orderBy: [{ needBy: { sort: 'asc', nulls: 'last' } }, { date: 'asc' }],
      take: 50,
      select: {
        id: true,
        item: true,
        trade: true,
        amount: true,
        needBy: true,
        requestedBy: true,
        project: { select: { id: true, name: true } },
        vendor: { select: { name: true } },
      },
    });
    return rows.map((e) => ({
      ...e,
      needBy: iso(e.needBy),
      amount: u.canSeeCost || e.requestedBy === u.id ? e.amount : null,
    }));
  }
}
