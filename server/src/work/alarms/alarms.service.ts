import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { addDays, occurrences } from '../office/office-calc';
import { day, iso } from '../work-lib';
import {
  beforeLabel,
  fireAt,
  isDue,
  kstAt,
  kstYmd,
  startLabel,
} from './alarm-calc';

const KEEP_SENT_MS = 30 * 86_400_000;

/**
 * 미리 알림 시계. 1분마다 현장 일정(HomeTaskAlarm)과 팀 일정(OfficeEvent.alarm)을 보고
 * 보낼 때가 된 것을 콘솔 알림함으로 보낸다. 문자 · 알림톡 · 푸시는 아직 보내지 않는다.
 * - 루틴 시계와 같이 JOB_WORKER=off 인 서버에서는 돌지 않는다 (ALARMS=off 로도 끌 수 있다)
 * - 서버가 여럿이어도 한 번만 보낸다: 보내기 전에 표시를 먼저 남기고(updateMany · createMany) 남긴 쪽만 보낸다
 * - 사람마다 알림 설정(끈 묶음 · 짧게)은 NotificationsService 가 거른다
 */
@Injectable()
export class AlarmsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(AlarmsService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.JOB_WORKER === 'off' || process.env.ALARMS === 'off')
      return;
    this.timer = setInterval(() => void this.tick(), 60_000);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async tick(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      await this.siteTasks(now).catch((e: Error) =>
        this.logger.warn(`현장 일정 미리 알림 오류: ${e.message}`),
      );
      await this.officeEvents(now).catch((e: Error) =>
        this.logger.warn(`팀 일정 미리 알림 오류: ${e.message}`),
      );
      if (now.getUTCMinutes() === 0)
        await this.prisma.officeAlarmSent
          .deleteMany({
            where: { at: { lt: new Date(now.getTime() - KEEP_SENT_MS) } },
          })
          .catch(() => undefined);
    } finally {
      this.running = false;
    }
  }

  /** 시작일이 어제 ~ 모레인 일정만 본다 (가장 이른 알림이 하루 전) */
  private window(now: Date) {
    const today = kstYmd(now);
    return { from: addDays(today, -1), to: addDays(today, 2) };
  }

  /* ───────── 현장 일정: 현장 담당자 + 같이 가는 직원 ───────── */

  async siteTasks(now: Date) {
    const { from, to } = this.window(now);
    const tasks = await this.prisma.scheduleTask.findMany({
      where: {
        startDate: { gte: day(from), lte: day(to) },
        done: false,
        project: { deletedAt: null },
      },
      select: {
        id: true,
        name: true,
        projectId: true,
        startDate: true,
        vendor: true,
        project: {
          select: { name: true, managerId: true, managerIds: true },
        },
      },
    });
    if (!tasks.length) return;
    const ids = tasks.map((t) => t.id);
    const [alarms, extras] = await Promise.all([
      this.prisma.homeTaskAlarm.findMany({ where: { taskId: { in: ids } } }),
      this.prisma.boardTaskExtra.findMany({
        where: { taskId: { in: ids } },
        select: { taskId: true, userIds: true, startTime: true },
      }),
    ]);
    const tm = new Map(tasks.map((t) => [t.id, t]));
    const xm = new Map(extras.map((x) => [x.taskId, x]));
    for (const a of alarms) {
      const t = tm.get(a.taskId);
      if (!t) continue;
      const x = xm.get(a.taskId);
      const start = kstAt(iso(t.startDate), x?.startTime);
      if (!isDue(start, a.alarm, now)) continue;
      const at = fireAt(start, a.alarm)!;
      // 일정이 뒤로 밀리면 보낼 시각이 지난번 보낸 시각보다 늦어지니 다시 보낸다
      const claimed = await this.prisma.homeTaskAlarm.updateMany({
        where: {
          taskId: a.taskId,
          alarm: a.alarm,
          OR: [{ sentAt: null }, { sentAt: { lt: at } }],
        },
        data: { sentAt: now },
      });
      if (!claimed.count) continue;
      const to = await this.active([
        t.project.managerId,
        ...t.project.managerIds,
        ...(x?.userIds ?? []),
      ]);
      await this.notifications.notifyUsers(to, {
        kind: 'schedule.reminder',
        title: `현장 일정 미리 알림: ${t.name}`,
        body: [
          `${beforeLabel(a.alarm)} 시작해요 (${startLabel(start)})`,
          [t.project.name, t.vendor].filter(Boolean).join(' · '),
        ].join('\n'),
        link: `/proj/${t.projectId}?tab=sched`,
      });
    }
  }

  /* ───────── 팀 일정: 담당자 (전 직원 일정이면 모두) ───────── */

  async officeEvents(now: Date) {
    const { from, to } = this.window(now);
    const events = await this.prisma.officeEvent.findMany({
      where: {
        alarm: { not: null },
        OR: [
          { repeat: null, date: { gte: day(from), lte: day(to) } },
          {
            repeat: { not: null },
            date: { lte: day(to) },
            OR: [{ repeatUntil: null }, { repeatUntil: { gte: day(from) } }],
          },
        ],
      },
    });
    let everyone: string[] | null = null;
    for (const e of events) {
      const days = occurrences(
        {
          date: iso(e.date),
          endDate: null,
          repeat: e.repeat,
          repeatUntil: e.repeatUntil ? iso(e.repeatUntil) : null,
        },
        from,
        to,
      );
      for (const on of days) {
        const start = kstAt(on, e.time);
        if (!isDue(start, e.alarm, now)) continue;
        const at = fireAt(start, e.alarm)!;
        const claimed = await this.prisma.officeAlarmSent.createMany({
          data: [{ eventId: e.id, at, on: day(on) }],
          skipDuplicates: true,
        });
        if (!claimed.count) continue;
        if (e.allStaff && !everyone) everyone = await this.staff();
        const ids = e.allStaff
          ? (everyone ?? [])
          : await this.active(e.assigneeIds);
        await this.notifications.notifyUsers(ids, {
          kind: 'office.reminder',
          title: `사무실 일정 미리 알림: ${e.title}`,
          body: [
            `${beforeLabel(e.alarm!)} 시작해요 (${startLabel(start)})`,
            e.place ? `장소: ${e.place}` : '',
            e.memo ?? '',
          ]
            .filter(Boolean)
            .join('\n'),
          link: '/office',
        });
      }
    }
  }

  /** 쉬는 계정을 빼고 겹친 사람을 하나로 */
  private async active(ids: (string | null | undefined)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return [];
    const us = await this.prisma.user.findMany({
      where: { id: { in: uniq }, active: true },
      select: { id: true },
    });
    return us.map((u) => u.id);
  }

  /** 콘솔을 쓰는 사람 모두 (대표 · 직원) */
  private async staff() {
    const us = await this.prisma.user.findMany({
      where: { kind: { in: ['ADMIN', 'STAFF'] }, active: true },
      select: { id: true },
    });
    return us.map((u) => u.id);
  }
}
