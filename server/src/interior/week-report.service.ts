import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  scheduleProgress,
  weekReportText,
  type WeekReportData,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { CompanyService } from './company.service';

const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 그 날이 든 주의 월요일 */
export function mondayOf(v: string) {
  const d = day(v);
  const dow = (d.getUTCDay() + 6) % 7; // 월 0 … 일 6
  return ymd(new Date(d.getTime() - dow * DAY));
}
const addDays = (v: string, n: number) =>
  ymd(new Date(day(v).getTime() + n * DAY));
/** 기본 사진 수 */
const PICK = 6;

/** 주간 보고 내용 계산 (순수 함수) */
export function buildWeek(
  weekStart: string,
  tasks: {
    trade: string;
    name: string;
    startDate: string;
    endDate: string;
    done: boolean;
  }[],
  logs: number,
  photos: number,
  today = kstToday(),
): WeekReportData {
  const from = weekStart;
  const to = addDays(from, 6);
  const nFrom = addDays(from, 7);
  const nTo = addDays(from, 13);
  const prevEnd = addDays(from, -1);
  // 지난 주말 공정률: 그때는 끝나지 않았을 공정(끝나는 날이 이번 주 이후)을 '안 끝남'으로 본다
  const prev = tasks.map((t) => ({
    ...t,
    done: t.done && t.endDate.slice(0, 10) <= prevEnd,
  }));
  const pick = (t: { trade: string; name: string }) => ({
    trade: t.trade,
    name: t.name,
  });
  const sd = (t: { startDate: string }) => t.startDate.slice(0, 10);
  const ed = (t: { endDate: string }) => t.endDate.slice(0, 10);
  // 그 주에 끝난 공정: 완료 표시했거나, 끝나는 날이 이미 지났을 때 (오늘 끝나는 건 아직 진행 중)
  const isDone = (t: { endDate: string; done: boolean }) =>
    ed(t) >= from && ed(t) <= to && (t.done || ed(t) < today);
  // 이번 주 보고면 오늘까지만 '진행 중'. 이번 주 안이라도 아직 시작 안 한 공정은 '다음 할 일'로
  const cut = from <= today && today < to ? today : to;
  return {
    from,
    to,
    progress: scheduleProgress(tasks, to < today ? to : today),
    prevProgress: scheduleProgress(prev, prevEnd),
    done: tasks.filter(isDone).map(pick),
    doing: tasks
      .filter((t) => !t.done && !isDone(t) && sd(t) <= cut && ed(t) >= from)
      .map(pick),
    next: tasks
      .filter(
        (t) =>
          !t.done &&
          ((sd(t) <= nTo && ed(t) >= nFrom) || (sd(t) > cut && sd(t) <= to)),
      )
      .map((t) => ({
        ...pick(t),
        start: sd(t) > cut || sd(t) >= nFrom ? sd(t) : nFrom,
        end: ed(t),
      })),
    later: (() => {
      const t = tasks.find((x) => !x.done && sd(x) > nTo);
      return t ? { ...pick(t), start: sd(t) } : null;
    })(),
    logs,
    photos,
  };
}

/**
 * 주간 공사 보고 (메뉴 proj). 지난주 공정 · 사진으로 초안을 만들고, 담당이 문구 · 사진을 고쳐
 * 고객 페이지에 올린다(PUBLISHED). 손님 문자는 문자 창(week.report)에서 승인함을 거쳐 보낸다.
 */
@Injectable()
export class WeekReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly company: CompanyService,
  ) {}

  /** 그 주 사진 (고객 페이지에서 숨긴 것 빼고) */
  private weekPhotos(projectId: string, from: string) {
    return this.prisma.sitePhoto.findMany({
      where: {
        projectId,
        hidden: false,
        takenAt: { gte: day(from), lte: day(addDays(from, 6)) },
      },
      orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }],
      take: 60,
      select: {
        id: true,
        trade: true,
        caption: true,
        takenAt: true,
        file: { select: { id: true, key: true } },
      },
    });
  }

  private async compute(projectId: string, weekStart: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        lead: { select: { name: true } },
        tasks: {
          orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
          select: {
            trade: true,
            name: true,
            startDate: true,
            endDate: true,
            done: true,
          },
        },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const to = addDays(weekStart, 6);
    const [logs, photos, co] = await Promise.all([
      this.prisma.siteLog.count({
        where: { projectId, date: { gte: day(weekStart), lte: day(to) } },
      }),
      this.weekPhotos(projectId, weekStart),
      this.company.get(),
    ]);
    // 기본 사진: 공종이 겹치지 않게 먼저 고르고, 모자라면 최근 것으로
    const chosen: string[] = [];
    const seen = new Set<string>();
    for (const ph of photos)
      if (chosen.length < PICK && !seen.has(ph.trade ?? '')) {
        chosen.push(ph.id);
        seen.add(ph.trade ?? '');
      }
    for (const ph of photos)
      if (chosen.length < PICK && !chosen.includes(ph.id)) chosen.push(ph.id);
    const data = buildWeek(
      weekStart,
      p.tasks.map((t) => ({
        ...t,
        startDate: ymd(t.startDate),
        endDate: ymd(t.endDate),
      })),
      logs,
      chosen.length,
    );
    const text = weekReportText(data, {
      company: co.name,
      customer: p.lead?.name ?? null,
      project: p.name,
    });
    return { data, text, photoIds: chosen };
  }

  private async view(r: {
    id: string;
    weekStart: Date;
    status: string;
    data: Prisma.JsonValue;
    text: string;
    photoIds: string[];
    publishedAt: Date | null;
    projectId: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    const ws = ymd(r.weekStart);
    const cand = await this.weekPhotos(r.projectId, ws);
    const extra = r.photoIds.filter((id) => !cand.some((c) => c.id === id));
    const more = extra.length
      ? await this.prisma.sitePhoto.findMany({
          where: { id: { in: extra }, projectId: r.projectId },
          select: {
            id: true,
            trade: true,
            caption: true,
            takenAt: true,
            file: { select: { id: true, key: true } },
          },
        })
      : [];
    const all = [...cand, ...more];
    const urls = await this.files.urls(all.map((x) => x.file));
    return {
      id: r.id,
      weekStart: ws,
      status: r.status,
      data: r.data as unknown as WeekReportData,
      text: r.text,
      photoIds: r.photoIds.filter((id) => all.some((x) => x.id === id)),
      publishedAt: r.publishedAt?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
      photos: all.map((x) => ({
        id: x.id,
        trade: x.trade,
        caption: x.caption,
        takenAt: ymd(x.takenAt),
        url: urls[x.file.id] ?? null,
      })),
    };
  }

  async list(projectId: string) {
    const rows = await this.prisma.weekReport.findMany({
      where: { projectId },
      orderBy: { weekStart: 'desc' },
      take: 60,
    });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  /** 그 주 보고 만들기 (이미 있으면 그대로 돌려준다). week 가 없으면 지난주 */
  async create(u: AuthUser | null, projectId: string, week?: string) {
    const ws = mondayOf(week ?? addDays(kstToday(), -7));
    if (ws > mondayOf(kstToday()))
      throw new BadRequestException(
        '아직 오지 않은 주는 보고를 만들 수 없어요.',
      );
    const have = await this.prisma.weekReport.findUnique({
      where: { projectId_weekStart: { projectId, weekStart: day(ws) } },
    });
    if (have) return { created: false, report: await this.view(have) };
    const c = await this.compute(projectId, ws);
    const r = await this.prisma.weekReport.create({
      data: {
        projectId,
        weekStart: day(ws),
        data: c.data as unknown as Prisma.InputJsonValue,
        text: c.text,
        photoIds: c.photoIds,
        createdBy: u?.id ?? null,
      },
    });
    if (u)
      await this.audit.log({
        actor: u,
        action: 'week.create',
        target: 'WeekReport',
        targetId: r.id,
        diff: { projectId, week: ws },
      });
    return { created: true, report: await this.view(r) };
  }

  private async get(id: string, pid: string) {
    const r = await this.prisma.weekReport.findUnique({ where: { id } });
    if (!r || r.projectId !== pid)
      throw new NotFoundException('주간 보고를 찾지 못했어요.');
    return r;
  }

  async update(
    u: AuthUser,
    pid: string,
    id: string,
    d: { text?: string; photoIds?: string[] },
  ) {
    const r = await this.get(id, pid);
    if (d.photoIds) {
      const ok = await this.prisma.sitePhoto.count({
        where: { id: { in: d.photoIds }, projectId: r.projectId },
      });
      if (ok !== new Set(d.photoIds).size)
        throw new BadRequestException('이 현장 사진이 아닌 것이 있어요.');
    }
    const text = d.text?.trim();
    if (d.text !== undefined && !text)
      throw new BadRequestException('보고 내용을 적어 주세요.');
    const data = r.data as unknown as WeekReportData;
    const n = await this.prisma.weekReport.update({
      where: { id },
      data: {
        text,
        photoIds: d.photoIds ? [...new Set(d.photoIds)] : undefined,
        ...(d.photoIds && {
          data: { ...data, photos: new Set(d.photoIds).size },
        }),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'week.update',
      target: 'WeekReport',
      targetId: id,
      diff: { text: d.text !== undefined, photos: d.photoIds?.length },
    });
    return this.view(n);
  }

  /** 공정 · 사진이 바뀌었을 때 다시 계산 (올리기 전만) */
  async rebuild(u: AuthUser, pid: string, id: string) {
    const r = await this.get(id, pid);
    if (r.status !== 'DRAFT')
      throw new BadRequestException(
        '고객 페이지에 올린 보고는 다시 만들 수 없어요. 먼저 내려 주세요.',
      );
    const c = await this.compute(r.projectId, ymd(r.weekStart));
    const n = await this.prisma.weekReport.update({
      where: { id },
      data: {
        data: c.data as unknown as Prisma.InputJsonValue,
        text: c.text,
        photoIds: c.photoIds,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'week.rebuild',
      target: 'WeekReport',
      targetId: id,
    });
    return this.view(n);
  }

  async publish(u: AuthUser, pid: string, id: string, on: boolean) {
    const r = await this.get(id, pid);
    const n = await this.prisma.weekReport.update({
      where: { id },
      data: on
        ? {
            status: 'PUBLISHED',
            publishedAt: r.publishedAt ?? new Date(),
            publishedBy: u.id,
          }
        : { status: 'DRAFT', publishedAt: null, publishedBy: null },
    });
    await this.audit.log({
      actor: u,
      action: on ? 'week.publish' : 'week.unpublish',
      target: 'WeekReport',
      targetId: id,
    });
    return this.view(n);
  }

  async remove(u: AuthUser, pid: string, id: string) {
    const r = await this.get(id, pid);
    if (r.status !== 'DRAFT')
      throw new BadRequestException(
        '고객 페이지에 올린 보고는 먼저 내린 뒤 지워 주세요.',
      );
    await this.prisma.weekReport.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'week.delete',
      target: 'WeekReport',
      targetId: id,
      diff: { week: ymd(r.weekStart) },
    });
  }

  /** 고객 페이지: 올린 보고만, 사진은 지금도 숨기지 않은 것만 */
  async forShare(projectId: string) {
    const rows = await this.prisma.weekReport.findMany({
      where: { projectId, status: 'PUBLISHED' },
      orderBy: { weekStart: 'desc' },
      take: 30,
    });
    const ids = rows.flatMap((r) => r.photoIds);
    const ph = ids.length
      ? await this.prisma.sitePhoto.findMany({
          where: { id: { in: ids }, projectId, hidden: false },
          select: {
            id: true,
            caption: true,
            trade: true,
            file: { select: { id: true, key: true } },
          },
        })
      : [];
    const urls = await this.files.urls(ph.map((x) => x.file));
    const byId = new Map(ph.map((x) => [x.id, x]));
    return rows.map((r) => {
      const d = r.data as unknown as WeekReportData;
      return {
        id: r.id,
        from: d.from,
        to: d.to,
        progress: d.progress,
        text: r.text,
        photos: r.photoIds.flatMap((id) => {
          const x = byId.get(id);
          return x
            ? [
                {
                  id,
                  caption: x.caption,
                  trade: x.trade,
                  url: urls[x.file.id] ?? null,
                },
              ]
            : [];
        }),
      };
    });
  }

  /** 월요일 루틴: 공사 중 현장마다 지난주 초안. 지난주 · 이번 주에 공정이 걸친 현장만 */
  async weeklyDrafts(today: string) {
    const ws = mondayOf(addDays(today, -7));
    const from = day(ws);
    const to = day(addDays(ws, 13));
    const ps = await this.prisma.project.findMany({
      where: {
        deletedAt: null,
        status: { in: ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] },
        tasks: { some: { startDate: { lte: to }, endDate: { gte: from } } },
      },
      select: { id: true, name: true, managerId: true },
    });
    const made: { id: string; name: string; managerId: string | null }[] = [];
    for (const p of ps) {
      const r = await this.create(null, p.id, ws);
      if (r.created) made.push(p);
    }
    return { week: ws, made };
  }
}
