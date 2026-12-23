import {
  BadRequestException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  AS_STATUS,
  CARE_KINDS,
  LEAD_STATUS,
  ROUTINES,
  type CareKind,
  milestoneState,
  type RoutineKey,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { CollectorService } from './collector.service';
import { CareService } from './care.service';
import { PayablesService } from './payables.service';
import { VatService } from './vat.service';
import { WeekReportService } from './week-report.service';
import { MonthReportService, prevMonth } from './month-report.service';
import { MessagesService } from './messages.service';
import { MetaOauthService } from './meta-oauth.service';
import { SalesService, staleLeads } from './sales.service';

const DAY = 86_400_000;
const KST = 9 * 3_600_000;
const ACTIVE = ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] as const;
/** 정해진 시각을 놓쳤을 때(서버가 꺼져 있었을 때) 이 시간 안이면 늦게라도 돈다 */
const CATCH_UP_MIN = 180;

const kstDate = (d = new Date()) =>
  new Date(d.getTime() + KST).toISOString().slice(0, 10);
const kstHM = (d = new Date()) =>
  new Date(d.getTime() + KST).toISOString().slice(11, 16);
const addDays = (v: string, n: number) =>
  new Date(Date.parse(`${v}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const day = (v: string) => new Date(`${v}T00:00:00Z`);
const kstStart = (v: string) => new Date(`${v}T00:00:00+09:00`);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const md = (v: string) => `${Number(v.slice(5, 7))}.${Number(v.slice(8, 10))}`;
const man = (n: number) =>
  n >= 10_000
    ? `${Math.round(n / 10_000).toLocaleString('ko-KR')}만원`
    : `${n.toLocaleString('ko-KR')}원`;
const toMin = (hm: string) =>
  Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** 지금(hm) 이 루틴 시각(time)이 됐고, 늦어도 CATCH_UP_MIN 안인지 */
export function dueNow(time: string, hm: string) {
  if (!/^\d{2}:\d{2}$/.test(time)) return false;
  const diff = toMin(hm) - toMin(time);
  return diff >= 0 && diff <= CATCH_UP_MIN;
}

interface Outcome {
  items: number;
  sent: number;
  text: string;
}
type Send = Map<string, string[]>; // userId → 줄들

/**
 * 루틴 (메뉴 routines). 서버 루틴은 작업 처리기가 켜진 프로세스에서 1분마다 시각을 보고 하루 한 번 돈다.
 * 여러 프로세스가 떠 있어도 Routine.lastRunAt 을 조건부로 고쳐 먼저 잡은 한 곳만 돈다.
 * 손으로 돌리기(run)는 오늘 정해진 실행과 상관없이 바로 돈다. 실행마다 RoutineRun 을 남긴다.
 */
@Injectable()
export class RoutinesService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RoutinesService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly collector: CollectorService,
    private readonly care: CareService,
    private readonly payables: PayablesService,
    private readonly vat: VatService,
    private readonly weeks: WeekReportService,
    private readonly sales: SalesService,
    private readonly months: MonthReportService,
    private readonly messages: MessagesService,
    private readonly meta: MetaOauthService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.JOB_WORKER === 'off' || process.env.ROUTINES === 'off')
      return;
    this.timer = setInterval(() => void this.tick(), 60_000);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async tick(now = new Date()) {
    await this.collector
      .watch()
      .catch((e: Error) => this.logger.warn(`수집기 감시 오류: ${e.message}`));
    try {
      const rows = await this.prisma.routine.findMany();
      const hm = kstHM(now);
      const start = kstStart(kstDate(now));
      for (const r of ROUTINES) {
        if (r.at !== 'server') continue;
        const row = rows.find((x) => x.key === r.key);
        if (row && !row.enabled) continue;
        if (!dueNow(row?.schedule || r.time, hm)) continue;
        if (!row)
          await this.prisma.routine.upsert({
            where: { key: r.key },
            create: { key: r.key },
            update: {},
          });
        const claimed = await this.prisma.routine.updateMany({
          where: {
            key: r.key,
            enabled: true,
            OR: [{ lastRunAt: null }, { lastRunAt: { lt: start } }],
          },
          data: { lastRunAt: now },
        });
        if (claimed.count) await this.run(r.key, 'cron');
      }
    } catch (e) {
      this.logger.warn(`루틴 시계 오류: ${(e as Error).message}`);
    }
  }

  async list() {
    const [rows, runs] = await Promise.all([
      this.prisma.routine.findMany(),
      this.prisma.routineRun.findMany({
        orderBy: { startedAt: 'desc' },
        take: 40,
      }),
    ]);
    return {
      scheduler:
        process.env.JOB_WORKER !== 'off' && process.env.ROUTINES !== 'off',
      routines: ROUTINES.map((r) => {
        const row = rows.find((x) => x.key === r.key);
        const last = runs.find((x) => x.routineKey === r.key);
        return {
          ...r,
          enabled: row?.enabled ?? true,
          time: row?.schedule || r.time,
          lastRun: last ? this.runView(last) : null,
        };
      }),
      runs: runs.map((x) => this.runView(x)),
    };
  }

  private runView(x: {
    id: string;
    routineKey: string;
    trigger: string;
    startedAt: Date;
    finishedAt: Date | null;
    status: string;
    summary: Prisma.JsonValue;
    error: string | null;
  }) {
    const s = (x.summary ?? {}) as Partial<Outcome>;
    return {
      id: x.id,
      key: x.routineKey,
      trigger: x.trigger,
      startedAt: x.startedAt.toISOString(),
      finishedAt: x.finishedAt?.toISOString() ?? null,
      status: x.status,
      items: s.items ?? 0,
      sent: s.sent ?? 0,
      text: s.text ?? null,
      error: x.error,
    };
  }

  private def(key: string) {
    const r = ROUTINES.find((x) => x.key === key);
    if (!r) throw new BadRequestException('없는 루틴이에요.');
    return r;
  }

  async update(
    u: AuthUser,
    key: string,
    d: { enabled?: boolean; time?: string },
  ) {
    const r = this.def(key);
    if (r.at !== 'server')
      throw new BadRequestException(
        '맥미니 루틴은 수집기가 생기면 켤 수 있어요.',
      );
    const data = {
      ...(d.enabled !== undefined && { enabled: d.enabled }),
      ...(d.time !== undefined && {
        schedule: d.time === r.time ? null : d.time,
      }),
    };
    await this.prisma.routine.upsert({
      where: { key },
      create: { key, ...data },
      update: data,
    });
    await this.audit.log({
      actor: u,
      action: 'routine.update',
      target: 'Routine',
      targetId: key,
      diff: data,
    });
    return this.list();
  }

  /** 손으로 돌리기 */
  async runNow(u: AuthUser, key: string) {
    const r = this.def(key);
    if (r.at !== 'server')
      throw new BadRequestException(
        '맥미니 루틴은 수집기가 생기면 돌릴 수 있어요.',
      );
    await this.audit.log({
      actor: u,
      action: 'routine.run',
      target: 'Routine',
      targetId: key,
    });
    await this.run(r.key, 'manual');
    return this.list();
  }

  private async run(key: RoutineKey, trigger: 'cron' | 'manual') {
    const run = await this.prisma.routineRun.create({
      data: {
        routineKey: key,
        trigger,
        startedAt: new Date(),
        status: 'running',
      },
    });
    let status = 'ok';
    let summary: Outcome | undefined;
    let error: string | null = null;
    try {
      summary = await this.exec(key, trigger);
      if (!summary.items) status = 'skipped';
    } catch (e) {
      status = 'failed';
      error = (e as Error).message.slice(0, 500);
      this.logger.warn(`루틴 ${key} 실패: ${error}`);
    }
    await this.prisma.$transaction([
      this.prisma.routineRun.update({
        where: { id: run.id },
        data: {
          finishedAt: new Date(),
          status,
          summary: summary as unknown as Prisma.InputJsonValue,
          error,
        },
      }),
      this.prisma.routine.upsert({
        where: { key },
        create: { key, lastStatus: status },
        update: { lastStatus: status },
      }),
    ]);
  }

  private exec(
    key: RoutineKey,
    trigger: 'cron' | 'manual' = 'manual',
  ): Promise<Outcome> {
    const today = kstDate();
    switch (key) {
      case 'brief.morning':
        return this.briefMorning(today);
      case 'payment.due':
        return this.paymentDue(today);
      case 'lead.stale':
        return this.leadStale(today);
      case 'as.unscheduled':
        return this.asUnscheduled();
      case 'schedule.tomorrow':
        return this.scheduleTomorrow(today);
      case 'place.stats':
        return this.placeStats(today);
      case 'care.due':
        return this.careDue(today);
      case 'vendor.pay':
        return this.vendorPay(today);
      case 'vat.check':
        return this.vatCheck(today, trigger === 'manual');
      case 'week.report':
        return this.weekReport(today, trigger === 'manual');
      case 'month.report':
        return this.monthReport(today, trigger === 'manual');
      case 'customer.notice':
        return this.customerNotice(today);
      case 'sns.token':
        return this.snsToken();
      default:
        throw new BadRequestException('서버에서 돌지 않는 루틴이에요.');
    }
  }

  // ───────────── 받는 사람 ─────────────

  /** 대표 + 그 메뉴 권한이 있는 직원 (cost 면 원가 열람 직원만) */
  private async usersFor(menu: string, cost = false) {
    const rows = await this.prisma.user.findMany({
      where: {
        active: true,
        OR: [
          { kind: 'ADMIN' },
          {
            kind: 'STAFF',
            ...(cost && { canSeeCost: true }),
            permissions: { some: { menu, access: { not: 'NONE' } } },
          },
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  private add(to: Send, ids: (string | null | undefined)[], line: string) {
    for (const id of new Set(ids.filter((x): x is string => !!x))) {
      const ls = to.get(id) ?? [];
      if (!ls.includes(line)) ls.push(line);
      to.set(id, ls);
    }
  }

  private async deliver(
    to: Send,
    kind: string,
    title: (n: number) => string,
    link: string,
  ) {
    for (const [userId, lines] of to) {
      await this.notifications.notifyUsers([userId], {
        kind: `routine.${kind}`,
        title: title(lines.length),
        body:
          lines.slice(0, 15).join('\n') +
          (lines.length > 15 ? `\n외 ${lines.length - 15}건` : ''),
        link,
      });
    }
    return to.size;
  }

  // ───────────── 루틴들 ─────────────

  private async briefMorning(today: string): Promise<Outcome> {
    const t = day(today);
    const start = kstStart(today);
    const end = new Date(start.getTime() + DAY);
    const [tasks, logs, ms, newLeads, asOpen, asToday] = await Promise.all([
      this.prisma.scheduleTask.findMany({
        where: {
          startDate: { lte: t },
          endDate: { gte: t },
          project: { status: { in: [...ACTIVE] } },
        },
        select: {
          trade: true,
          startDate: true,
          projectId: true,
          project: { select: { name: true } },
        },
      }),
      this.prisma.leadLog.findMany({
        where: { scheduledAt: { gte: start, lt: end }, done: false },
        select: { scheduledAt: true, lead: { select: { name: true } } },
        orderBy: { scheduledAt: 'asc' },
      }),
      this.unpaid(),
      this.prisma.lead.count({
        where: { receivedAt: day(addDays(today, -1)) },
      }),
      this.prisma.asTicket.count({
        where: { status: { in: ['RECEIVED', 'SCHEDULED'] } },
      }),
      this.prisma.asTicket.count({
        where: { status: 'SCHEDULED', visitAt: { gte: start, lt: end } },
      }),
    ]);
    const sites = new Set(tasks.map((x) => x.projectId)).size;
    const starting = tasks.filter((x) => iso(x.startDate) === today);
    const soon = addDays(today, 3);
    const due = ms.filter((m) => m.due && m.due <= soon && m.due >= today);
    const overdue = ms.filter((m) => m.state === 'OVERDUE');
    const lines = [
      `공정 진행 현장 ${sites}곳${starting.length ? ` · 오늘 시작 ${starting.map((x) => `${x.project.name} ${x.trade}`).join(', ')}` : ''}`,
      `오늘 상담 · 실측 약속 ${logs.length}건${
        logs.length
          ? ` (${logs
              .slice(0, 5)
              .map((l) => `${kstHM(l.scheduledAt!)} ${l.lead.name}`)
              .join(', ')})`
          : ''
      }`,
      `3일 안에 받을 돈 ${due.length}건 ${man(due.reduce((a, m) => a + m.left, 0))}${overdue.length ? ` · 연체 ${overdue.length}건 ${man(overdue.reduce((a, m) => a + m.left, 0))}` : ''}`,
      `어제 들어온 문의 ${newLeads}건`,
      `처리 중인 A/S ${asOpen}건${asToday ? ` · 오늘 방문 ${asToday}건` : ''}`,
    ];
    const ids = (
      await this.prisma.user.findMany({
        where: { active: true, kind: 'ADMIN' },
        select: { id: true },
      })
    ).map((u) => u.id);
    const to: Send = new Map(ids.map((id) => [id, lines]));
    const sent = await this.deliver(
      to,
      'brief.morning',
      () => `${md(today)} 아침 요약`,
      '/',
    );
    return { items: lines.length, sent, text: lines.join(' / ') };
  }

  /** 남은 돈이 있는 회차 (진행 · 준공 현장) */
  private async unpaid() {
    const today = kstDate();
    const ms = await this.prisma.paymentMilestone.findMany({
      where: { project: { status: { in: [...ACTIVE, 'COMPLETED'] } } },
      select: {
        label: true,
        amount: true,
        dueDate: true,
        payments: { select: { amount: true } },
        project: { select: { id: true, name: true, managerId: true } },
      },
    });
    return ms
      .map((m) => {
        const paid = m.payments.reduce((a, x) => a + x.amount, 0);
        const due = iso(m.dueDate);
        return {
          label: m.label,
          project: m.project,
          due,
          left: Math.max(0, m.amount - paid),
          state: milestoneState(
            { amount: m.amount, paid, dueDate: due },
            today,
          ),
        };
      })
      .filter((m) => m.left > 0);
  }

  private async paymentDue(today: string): Promise<Outcome> {
    const soon = addDays(today, 3);
    const ms = (await this.unpaid()).filter(
      (m) => m.state === 'OVERDUE' || (m.due && m.due <= soon),
    );
    const fin = await this.usersFor('fin', true);
    const to: Send = new Map();
    for (const m of ms) {
      const line = `${m.state === 'OVERDUE' ? '[연체] ' : ''}${m.due ? md(m.due) : ''} ${m.project.name} ${m.label} ${man(m.left)}`;
      this.add(to, [...fin, m.project.managerId], line);
    }
    const sent = await this.deliver(
      to,
      'payment.due',
      (n) => `받을 돈 ${n}건 (3일 안 · 연체)`,
      '/fin',
    );
    return { items: ms.length, sent, text: `회차 ${ms.length}건` };
  }

  /** 연락 끊긴 문의 (영업 현황과 같은 기준: 신규 1일 · 상담 · 실측 7일 · 견적 5일 넘게 기록 없음) */
  private async leadStale(today: string): Promise<Outcome> {
    const [open, names] = await Promise.all([
      this.sales.openLeads(),
      this.sales.names(),
    ]);
    const leads = staleLeads(open, today, names);
    const all = await this.usersFor('lead');
    const to: Send = new Map();
    for (const l of leads) {
      const what =
        l.status === 'NEW'
          ? `문의 ${l.days}일째 연락 없음`
          : `${LEAD_STATUS[l.status as keyof typeof LEAD_STATUS]} 뒤 ${l.days}일 기록 없음${l.viewed ? ` · 견적 봄 ${md(l.viewed)}` : ''}`;
      const line = `${l.name} (${l.source}) ${what}`;
      this.add(to, l.managerId ? [l.managerId] : all, line);
    }
    const sent = await this.deliver(
      to,
      'lead.stale',
      (n) => `연락이 끊긴 문의 ${n}건`,
      '/lead?view=sales',
    );
    return { items: leads.length, sent, text: `문의 ${leads.length}건` };
  }

  private async asUnscheduled(): Promise<Outcome> {
    const ts = await this.prisma.asTicket.findMany({
      where: {
        status: 'RECEIVED',
        visitAt: null,
        createdAt: { lt: new Date(Date.now() - 2 * DAY) },
      },
      select: {
        no: true,
        title: true,
        project: { select: { name: true, managerId: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const all = await this.usersFor('as');
    const to: Send = new Map();
    for (const t of ts) {
      this.add(
        to,
        [...all, t.project.managerId],
        `${t.no} ${t.project.name} · ${t.title}`,
      );
    }
    const sent = await this.deliver(
      to,
      'as.unscheduled',
      (n) => `방문 일정이 없는 A/S ${n}건 (${AS_STATUS.RECEIVED})`,
      '/as',
    );
    return { items: ts.length, sent, text: `A/S ${ts.length}건` };
  }

  /** 수집기에 맡기기만 한다. 결과는 수집기가 보내면 PlaceStat 에 쌓인다 */
  private async placeStats(today: string): Promise<Outcome> {
    const job = await this.collector.collect(today);
    if (!job)
      return {
        items: 0,
        sent: 0,
        text: '플레이스 번호가 없어요 (네이버 플레이스 화면에서 넣어 주세요)',
      };
    return {
      items: 1,
      sent: 0,
      text: process.env.COLLECTOR_TOKEN
        ? '맥미니 수집기에 맡겼어요'
        : '맡겼지만 수집기 키(COLLECTOR_TOKEN)가 서버에 없어요',
    };
  }

  private async scheduleTomorrow(today: string): Promise<Outcome> {
    const tomorrow = addDays(today, 1);
    const tasks = await this.prisma.scheduleTask.findMany({
      where: {
        startDate: day(tomorrow),
        project: { status: { in: [...ACTIVE] } },
      },
      select: {
        trade: true,
        name: true,
        project: { select: { name: true, managerId: true } },
      },
    });
    const admins = await this.usersFor('sched');
    const to: Send = new Map();
    for (const t of tasks) {
      const line = `${t.project.name} · ${t.trade}${t.name && t.name !== t.trade ? ` (${t.name})` : ''}`;
      this.add(to, t.project.managerId ? [t.project.managerId] : admins, line);
    }
    const sent = await this.deliver(
      to,
      'schedule.tomorrow',
      (n) => `내일(${md(tomorrow)}) 시작 공정 ${n}건`,
      '/sched',
    );
    return { items: tasks.length, sent, text: `공정 ${tasks.length}건` };
  }

  /** 사후 관리: 준공 현장의 연락 할 일을 맞추고, 때가 됐는데 안 알린 것을 현장 담당 · A/S 담당에게 */
  private async careDue(today: string): Promise<Outcome> {
    await this.care.ensureAll();
    const ts = await this.care.dueToNotify(today);
    const all = await this.usersFor('as');
    const to: Send = new Map();
    for (const t of ts) {
      const who = t.project.lead?.name ? ` (${t.project.lead.name}님)` : '';
      this.add(
        to,
        [...all, t.project.managerId],
        `${t.project.name}${who} · ${CARE_KINDS[t.kind as CareKind]?.label ?? t.kind} · ${md(iso(t.dueOn)!)}`,
      );
    }
    const sent = await this.deliver(
      to,
      'care.due',
      (n) => `사후 관리 연락할 때가 된 현장 ${n}곳`,
      '/as?tab=care',
    );
    await this.care.markNotified(ts.map((t) => t.id));
    return { items: ts.length, sent, text: `연락 ${ts.length}건` };
  }

  /** 오늘 지급할 협력업체 대금 + 밀린 지급 합계를 원가 권한이 있는 지출 담당에게 */
  private async vendorPay(today: string): Promise<Outcome> {
    const owed = await this.payables.owed(today);
    const due = owed.filter((x) => x.state === 'TODAY');
    const late = owed.filter((x) => x.state === 'OVERDUE');
    if (!due.length && !late.length)
      return { items: 0, sent: 0, text: '오늘 지급할 것 없음' };
    const n = (v: number) => v.toLocaleString('ko-KR');
    const lines = due.map(
      (x) =>
        `${x.vendor?.name ?? '업체 미지정'} · ${x.project.name} · ${x.item} · ${n(x.amount)}원`,
    );
    if (late.length)
      lines.push(
        `밀린 지급 ${late.length}건 · ${n(late.reduce((a, x) => a + x.amount, 0))}원`,
      );
    const to: Send = new Map();
    for (const l of lines) this.add(to, await this.usersFor('exp', true), l);
    const sum = due.reduce((a, x) => a + x.amount, 0);
    const sent = await this.deliver(
      to,
      'vendor.pay',
      () =>
        due.length
          ? `오늘 협력업체 지급 ${due.length}건 · ${n(sum)}원`
          : `밀린 협력업체 지급 ${late.length}건`,
      '/exp?tab=pay',
    );
    return {
      items: due.length + late.length,
      sent,
      text: `오늘 ${due.length}건 · 밀림 ${late.length}건`,
    };
  }

  /**
   * 부가세 신고 달(1 · 4 · 7 · 10월) 10일 · 20일에 지난 분기 증빙 빠짐을 알린다 (신고 마감 25일).
   * 직접 실행하면 날짜와 상관없이 지난 분기를 본다.
   */
  private async vatCheck(today: string, force: boolean): Promise<Outcome> {
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    const d = Number(today.slice(8, 10));
    if (!force && !([1, 4, 7, 10].includes(m) && (d === 10 || d === 20)))
      return { items: 0, sent: 0, text: '신고 점검일 아님' };
    const [qy, qq] = m <= 3 ? [y - 1, 4] : [y, Math.floor((m - 1) / 3)];
    const v = await this.vat.quarter(qy, qq);
    const t = v.totals;
    const items = t.salesMissing + t.purchaseMissing;
    if (!items) return { items: 0, sent: 0, text: `${v.label} 빠진 증빙 없음` };
    const n = (x: number) => x.toLocaleString('ko-KR');
    const lines = [
      `${v.label} · 신고 마감 ${md(v.due)}`,
      ...(t.salesMissing ? [`매출 증빙 발행 필요 ${t.salesMissing}건`] : []),
      ...(t.purchaseMissing
        ? [`매입 증빙 확인 필요 ${t.purchaseMissing}건`]
        : []),
      `예상 납부 세액 ${n(t.payable)}원 (참고용)`,
    ];
    const to: Send = new Map();
    for (const l of lines) this.add(to, await this.usersFor('fin', true), l);
    const sent = await this.deliver(
      to,
      'vat.check',
      () => `부가세 증빙 점검 · 빠진 것 ${items}건`,
      `/fin?tab=vat&y=${qy}&q=${qq}`,
    );
    return {
      items,
      sent,
      text: `${v.label} 매출 ${t.salesMissing} · 매입 ${t.purchaseMissing}`,
    };
  }

  /** 월요일(손으로 돌리면 아무 날): 공사 중 현장 지난주 보고 초안 → 현장 담당(없으면 현장 메뉴 쓰는 사람) */
  private async weekReport(today: string, force: boolean): Promise<Outcome> {
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
    if (!force && dow !== 1) return { items: 0, sent: 0, text: '월요일 아님' };
    const r = await this.weeks.weeklyDrafts(today);
    if (!r.made.length)
      return { items: 0, sent: 0, text: `${r.week} 주 새 초안 없음` };
    const proj = await this.usersFor('proj');
    const to: Send = new Map();
    for (const p of r.made)
      this.add(to, p.managerId ? [p.managerId] : proj, p.name);
    const sent = await this.deliver(
      to,
      'week.report',
      (n) => `주간 공사 보고 초안 ${n}건 · 확인하고 손님께 보내 주세요`,
      r.made.length === 1 ? `/proj/${r.made[0].id}?tab=week` : '/proj',
    );
    return {
      items: r.made.length,
      sent,
      text: `${r.week} 주 초안 ${r.made.length}건`,
    };
  }

  /** 매달 1일(손으로 돌리면 아무 날): 지난달 월마감 숫자 → 원가 권한이 있는 수금 · 손익 담당 */
  private async monthReport(today: string, force: boolean): Promise<Outcome> {
    if (!force && today.slice(8, 10) !== '01')
      return { items: 0, sent: 0, text: '1일 아님' };
    const month = prevMonth(today.slice(0, 7));
    const r = await this.months.live(month, today);
    const n = (x: number) => `${x.toLocaleString('ko-KR')}원`;
    const b = r.balances;
    const lines = [
      `입금 ${n(r.sales.total)} (${r.sales.count}건)`,
      `원가 ${n(r.cost.total)} (지출 ${n(r.cost.expenses)} · 인건비 ${n(r.cost.labor)})`,
      `현금 흐름 ${r.cash.net < 0 ? '−' : '+'}${n(Math.abs(r.cash.net))} (업체 지급 ${n(r.cash.vendorPaid)} · 급여 ${n(r.cash.payrollPaid)})`,
      `부가세 예상 ${n(r.vat.payable)} (참고용)`,
      `받을 돈 ${n(b.receivable)}${b.receivableOverdue ? ` · 연체 ${n(b.receivableOverdue)}` : ''}`,
      `업체에 줄 돈 ${n(b.owed)}${b.owedOverdue ? ` · 밀림 ${n(b.owedOverdue)}` : ''}`,
      ...r.warnings.slice(0, 5).map((w) => `확인: ${w}`),
    ];
    const to: Send = new Map();
    for (const l of lines) this.add(to, await this.usersFor('fin', true), l);
    const sent = await this.deliver(
      to,
      'month.report',
      () => `${r.label} 월마감 리포트 · 확인하고 마감해 주세요`,
      `/fin?tab=month&m=${month}`,
    );
    return {
      items: 1,
      sent,
      text: `${r.label} 입금 ${n(r.sales.total)} · 원가 ${n(r.cost.total)}`,
    };
  }

  /** 손님 자동 안내를 켠 현장: 내일 시작하는 공정을 손님 문자 초안으로 (현장 · 시작일마다 한 건) → 승인함, 대표에게 한 번 알림 */
  /** 인스타 · 스레드 60일 토큰 연장. 실패하면 연결 화면에 다시 연결 표시가 뜨고 이 실행은 실패로 남는다 */
  private async snsToken(): Promise<Outcome> {
    const r = await this.meta.refreshTokens();
    if (!r.items) return { items: 0, sent: 0, text: '연장할 토큰 없음' };
    const failed = r.lines.filter((l) => l.includes('실패'));
    if (failed.length) throw new Error(failed.join(' / '));
    return { items: r.items, sent: 0, text: r.lines.join(' · ') };
  }

  private async customerNotice(today: string): Promise<Outcome> {
    const tomorrow = new Date(day(today).getTime() + DAY);
    const tasks = await this.prisma.scheduleTask.findMany({
      where: {
        startDate: tomorrow,
        done: false,
        project: {
          notifyOn: true,
          notifyKinds: { has: 'cust.task' },
          status: { in: ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] },
        },
      },
      orderBy: [{ projectId: 'asc' }, { sort: 'asc' }],
      select: {
        id: true,
        projectId: true,
        project: { select: { name: true } },
      },
    });
    const first = new Map<string, (typeof tasks)[number]>();
    for (const t of tasks)
      if (!first.has(t.projectId)) first.set(t.projectId, t);
    if (!first.size)
      return { items: 0, sent: 0, text: '내일 시작하는 공정 없음' };
    const made: string[] = [];
    const skipped: string[] = [];
    for (const t of first.values()) {
      const r = await this.messages.autoDraft(
        'cust.task',
        t.id,
        'routine:customer.notice',
        { quiet: true },
      );
      if (r.made) made.push(t.project.name);
      else if (r.reason !== '이미 만든 안내')
        skipped.push(`${t.project.name}(${r.reason})`);
    }
    if (made.length)
      await this.notifications.notifyAdmins({
        kind: 'routine.customer.notice',
        title: `손님 공정 시작 안내 ${made.length}건 · 승인하면 보내요`,
        body: made.join(', ').slice(0, 300),
        link: '/approvals',
      });
    return {
      items: first.size,
      sent: made.length,
      text: [
        made.length ? `초안 ${made.length}건` : '새 초안 없음',
        ...(skipped.length ? [`건너뜀 ${skipped.join(', ')}`] : []),
      ]
        .join(' · ')
        .slice(0, 300),
    };
  }
}
