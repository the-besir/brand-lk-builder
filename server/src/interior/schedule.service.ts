import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { autoSchedule, nextWorkDay } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { syncDueDates } from './billing.service';
import type { AutoScheduleDto, CreateTaskDto, UpdateTaskDto } from './site.dto';

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const DAY = 86_400_000;

/** 진행 중으로 보는 현장 (전체 공정 일정표) */
const ACTIVE = ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] as const;

/**
 * 공정표: 현장별 공정(ScheduleTask)과 전체 공정 일정표.
 * 공정이 바뀌면 중도금 예정일(6번째 공정 시작)을 다시 맞춘다.
 */
@Injectable()
export class ScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(projectId: string) {
    return this.prisma.scheduleTask.findMany({
      where: { projectId },
      orderBy: [{ sort: 'asc' }, { startDate: 'asc' }],
    });
  }

  /**
   * 자동 생성: 계약한 견적에 나온 공종만(견적이 없으면 14개 전부) 순서대로 기본 일수만큼 이어 붙인다.
   * 시작일은 받은 값 → 현장 착공일 → 오늘. 현장 착공 · 준공일이 비어 있으면 공정표 날짜로 채운다.
   */
  async auto(u: AuthUser, projectId: string, d: AutoScheduleDto) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        estimate: { select: { items: { select: { trade: true } } } },
        _count: { select: { tasks: true } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    if (p._count.tasks && !d.replace)
      throw new BadRequestException(
        '이미 공정표가 있어요. 지우고 다시 만들려면 다시 만들기를 골라 주세요.',
      );
    const start =
      d.start?.slice(0, 10) ??
      (p.startDate ? iso(p.startDate) : null) ??
      kstToday();
    const trades = [...new Set(p.estimate?.items.map((i) => i.trade) ?? [])];
    const plan = autoSchedule(start, trades);
    const last = plan[plan.length - 1];
    await this.prisma.$transaction(async (tx) => {
      await tx.scheduleTask.deleteMany({ where: { projectId } });
      await tx.scheduleTask.createMany({
        data: plan.map((t, i) => ({
          projectId,
          sort: i,
          trade: t.trade,
          name: t.name,
          startDate: day(t.startDate),
          endDate: day(t.endDate),
        })),
      });
      const upd: Prisma.ProjectUpdateInput = {};
      if (!p.startDate) upd.startDate = day(plan[0]?.startDate ?? start);
      if (!p.endDate && last) upd.endDate = day(last.endDate);
      const np = Object.keys(upd).length
        ? await tx.project.update({ where: { id: projectId }, data: upd })
        : p;
      await syncDueDates(tx, np);
    });
    await this.audit.log({
      actor: u,
      action: 'schedule.auto',
      target: 'Project',
      targetId: projectId,
      diff: { start, tasks: plan.length, replace: !!d.replace },
    });
    return this.list(projectId);
  }

  async add(u: AuthUser, projectId: string, d: CreateTaskDto) {
    await this.mustProject(projectId);
    if (d.endDate < d.startDate)
      throw new BadRequestException('끝나는 날이 시작일보다 빨라요.');
    const last = await this.prisma.scheduleTask.findFirst({
      where: { projectId },
      orderBy: { sort: 'desc' },
      select: { sort: true },
    });
    const t = await this.prisma.scheduleTask.create({
      data: {
        projectId,
        sort: (last?.sort ?? -1) + 1,
        trade: d.trade,
        name: d.name.trim(),
        startDate: day(d.startDate),
        endDate: day(d.endDate),
        vendor: d.vendor?.trim() || null,
        vendorId: await this.vendorIdOf(d.vendor),
        memo: d.memo?.trim() || null,
      },
    });
    await this.afterChange(projectId);
    await this.audit.log({
      actor: u,
      action: 'schedule.task.create',
      target: 'ScheduleTask',
      targetId: t.id,
      diff: { projectId, name: t.name },
    });
    return this.list(projectId);
  }

  /** 공정 고치기. shiftFollowing 이면 끝나는 날이 움직인 만큼 뒤 공정(순서상 뒤)도 민다 */
  async update(u: AuthUser, projectId: string, tid: string, d: UpdateTaskDto) {
    const t = await this.prisma.scheduleTask.findFirst({
      where: { id: tid, projectId },
    });
    if (!t) throw new NotFoundException('공정을 찾지 못했어요.');
    const start = d.startDate ? day(d.startDate) : t.startDate;
    const end = d.endDate ? day(d.endDate) : t.endDate;
    if (end < start)
      throw new BadRequestException('끝나는 날이 시작일보다 빨라요.');
    const delta = Math.round((+end - +t.endDate) / DAY);
    // 트랜잭션 밖에서 미리 찾는다 (안에서 다른 연결로 읽으면 트랜잭션을 기다리다 막힌다)
    const vendorId =
      d.vendor === undefined ? undefined : await this.vendorIdOf(d.vendor);
    await this.prisma.$transaction(async (tx) => {
      await tx.scheduleTask.update({
        where: { id: tid },
        data: {
          trade: d.trade,
          name: d.name?.trim(),
          startDate: start,
          endDate: end,
          done: d.done,
          vendor: d.vendor === undefined ? undefined : d.vendor?.trim() || null,
          vendorId,
          memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
        },
      });
      if (d.shiftFollowing && delta !== 0) {
        const after = await tx.scheduleTask.findMany({
          where: { projectId, sort: { gt: t.sort }, done: false },
        });
        for (const x of after) {
          // 미는 쪽이면 쉬는 날을 건너뛴다
          const s = new Date(+x.startDate + delta * DAY);
          const ns = delta > 0 ? day(nextWorkDay(iso(s))) : s;
          const len = +x.endDate - +x.startDate;
          await tx.scheduleTask.update({
            where: { id: x.id },
            data: { startDate: ns, endDate: new Date(+ns + len) },
          });
        }
      }
    });
    await this.afterChange(projectId);
    await this.audit.log({
      actor: u,
      action: 'schedule.task.update',
      target: 'ScheduleTask',
      targetId: tid,
      diff: { ...d },
    });
    return this.list(projectId);
  }

  async remove(u: AuthUser, projectId: string, tid: string) {
    const r = await this.prisma.scheduleTask.deleteMany({
      where: { id: tid, projectId },
    });
    if (!r.count) throw new NotFoundException('공정을 찾지 못했어요.');
    await this.afterChange(projectId);
    await this.audit.log({
      actor: u,
      action: 'schedule.task.delete',
      target: 'ScheduleTask',
      targetId: tid,
      diff: { projectId },
    });
    return this.list(projectId);
  }

  /** 전체 공정 일정표: 진행 현장들의 공정 중 기간(from ~ to)에 걸친 것 */
  async board(from?: string, to?: string) {
    const f = from ? day(from) : day(kstToday());
    const t = to ? day(to) : new Date(+f + 56 * DAY);
    const projects = await this.prisma.project.findMany({
      where: { deletedAt: null, status: { in: [...ACTIVE] } },
      select: {
        id: true,
        name: true,
        status: true,
        startDate: true,
        endDate: true,
        manager: { select: { name: true } },
        tasks: {
          where: { startDate: { lte: t }, endDate: { gte: f } },
          orderBy: [{ sort: 'asc' }, { startDate: 'asc' }],
        },
      },
      orderBy: [{ startDate: { sort: 'asc', nulls: 'last' } }],
    });
    return { from: iso(f), to: iso(t), projects };
  }

  /** 업체 이름이 협력업체(사용 중)와 똑같으면 그 업체와 잇는다 */
  private async vendorIdOf(name: string | null | undefined) {
    const n = name?.trim();
    if (!n) return null;
    const v = await this.prisma.vendor.findFirst({
      where: { name: n, active: true },
      select: { id: true },
    });
    return v?.id ?? null;
  }

  private async mustProject(id: string) {
    const p = await this.prisma.project.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
  }

  /** 공정이 바뀐 뒤: 중도금 예정일(6번째 공정 시작) 다시 맞추기 */
  private async afterChange(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, contractDate: true, startDate: true, endDate: true },
    });
    if (p) await syncDueDates(this.prisma, p);
  }
}
