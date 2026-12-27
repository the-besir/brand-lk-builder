import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import {
  decryptField,
  encryptField,
  randomToken,
  sha256,
} from '../common/crypto';
import { BudgetService } from '../interior/budget.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AsExtraDto,
  LaborPutDto,
  QrRowDto,
  QrSetDto,
  StampDto,
} from './consult.dto';
import { day, iso, kstToday, WorkLib } from './work-lib';

const UNNAMED = '이름 없음';
const addMonth = (m: string, n: number) =>
  new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1))
    .toISOString()
    .slice(0, 7);

/**
 * 프로젝트 > 현장 출근부 · 출퇴근 QR, 그리고 A/S 추가 항목.
 * 출근부는 급여의 출역(PayDay, 사람 · 날짜마다 한 줄)과 같은 자료라서, 한 사람은 하루에 한 현장에만 적힌다.
 */
@Injectable()
export class LaborService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly budget: BudgetService,
    private readonly lib: WorkLib,
  ) {}

  /* ───────── 출근부 ───────── */

  async labor(u: AuthUser, projectId: string, month = kstToday().slice(0, 7)) {
    await this.lib.project(projectId);
    const from = day(`${month}-01`);
    const to = day(`${addMonth(month, 1)}-01`);
    const [days, workers, tasks] = await Promise.all([
      this.prisma.payDay.findMany({
        where: { projectId, date: { gte: from, lt: to } },
        include: { worker: { select: { name: true, trade: true } } },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.payWorker.findMany({
        where: { active: true, kind: 'DAILY' },
        select: { id: true, name: true, trade: true },
        orderBy: { name: 'asc' },
      }),
      this.lib.tasks(projectId),
    ]);
    return {
      month,
      records: days.map((d) => ({
        id: d.id,
        workerId: d.workerId,
        name: d.worker.name,
        trade: d.worker.trade,
        date: iso(d.date),
        units: d.units,
        memo: d.memo,
        ...(u.canSeeCost ? { rate: d.rate } : {}),
      })),
      workers: workers.filter((w) => !w.name.startsWith(UNNAMED)),
      tasks,
    };
  }

  /** 이름으로 사람 찾기 (없으면 일용직으로 새로). 이름 없음은 공종마다 한 사람 */
  private async workerByName(u: AuthUser, name: string, trade?: string) {
    const w = await this.prisma.payWorker.findFirst({
      where: { name, active: true },
      orderBy: { createdAt: 'asc' },
    });
    if (w) return w;
    const made = await this.prisma.payWorker.create({
      data: { name, kind: 'DAILY', trade: trade || null },
    });
    await this.audit.log({
      actor: u,
      action: 'pay.worker.create',
      target: 'PayWorker',
      targetId: made.id,
      diff: { name, from: 'labor' },
    });
    return made;
  }

  /** 한 사람의 그날 공수를 정한다. 0 이면 뺀다. 고치지 못하면 이유를 던진다 */
  private async setDay(
    u: AuthUser,
    projectId: string,
    workerId: string,
    date: string,
    units: number,
    memo?: string,
    maxUnits = 2,
  ) {
    const w = await this.prisma.payWorker.findUnique({
      where: { id: workerId },
    });
    if (!w) throw new NotFoundException('사람을 찾지 못했어요.');
    if (units > maxUnits)
      throw new BadRequestException(
        `한 사람은 하루 ${maxUnits}공수까지 적을 수 있어요.`,
      );
    const paid = await this.prisma.payStub.findFirst({
      where: { workerId, month: date.slice(0, 7), status: 'PAID' },
      select: { id: true },
    });
    if (paid)
      throw new BadRequestException(
        `${w.name} 님 ${date.slice(0, 7)} 급여는 지급 완료라 출역을 바꿀 수 없어요.`,
      );
    const key = { workerId_date: { workerId, date: day(date) } };
    const was = await this.prisma.payDay.findUnique({
      where: key,
      include: { project: { select: { name: true } } },
    });
    if (was && was.projectId && was.projectId !== projectId)
      throw new BadRequestException(
        `${w.name} 님은 이날 다른 현장(${was.project?.name ?? '다른 현장'})에 적혀 있어요.`,
      );
    if (!units)
      await this.prisma.payDay.deleteMany({
        where: { workerId, date: day(date) },
      });
    else
      await this.prisma.payDay.upsert({
        where: key,
        create: {
          workerId,
          projectId,
          date: day(date),
          units,
          rate: w.daily ?? 0,
          memo: memo?.trim() || null,
          by: u.id,
        },
        update: {
          projectId,
          units,
          memo: memo === undefined ? undefined : memo.trim() || null,
        },
      });
  }

  async putLabor(u: AuthUser, projectId: string, d: LaborPutDto) {
    await this.lib.project(projectId);
    let workerId = d.workerId;
    let max = 2;
    if (!workerId) {
      if (d.unnamed) {
        workerId = (
          await this.workerByName(
            u,
            d.trade ? `${UNNAMED} · ${d.trade}` : UNNAMED,
            d.trade,
          )
        ).id;
        max = 50; // 이름 없이 인원만 적을 때는 여러 명
      } else if (d.name?.trim()) {
        workerId = (await this.workerByName(u, d.name.trim(), d.trade)).id;
      } else throw new BadRequestException('누구인지 골라 주세요.');
    } else if (
      (
        await this.prisma.payWorker.findUnique({
          where: { id: workerId },
          select: { name: true },
        })
      )?.name.startsWith(UNNAMED)
    )
      max = 50;
    if (d.unnamed && d.units) {
      // 이름 없음은 더하기: 이미 있으면 그 위에 얹는다
      const was = await this.prisma.payDay.findUnique({
        where: { workerId_date: { workerId, date: day(d.date) } },
        select: { units: true, projectId: true },
      });
      if (was?.projectId === projectId)
        d.units = Math.min(50, was.units + d.units);
    }
    await this.setDay(u, projectId, workerId, d.date, d.units, d.memo, max);
    await this.budget.check(projectId);
    return this.labor(u, projectId, d.date.slice(0, 7));
  }

  /** 앞서 적은 마지막 날의 사람들을 이날로 (이미 적힌 사람 · 다른 현장에 적힌 사람은 건너뜀) */
  async copyPrev(u: AuthUser, projectId: string, date: string) {
    await this.lib.project(projectId);
    const prev = await this.prisma.payDay.findFirst({
      where: { projectId, date: { lt: day(date) } },
      orderBy: { date: 'desc' },
      select: { date: true },
    });
    let copied = 0;
    if (prev) {
      const rows = await this.prisma.payDay.findMany({
        where: { projectId, date: prev.date },
      });
      for (const r of rows) {
        try {
          const taken = await this.prisma.payDay.findUnique({
            where: { workerId_date: { workerId: r.workerId, date: day(date) } },
          });
          if (taken) continue;
          await this.setDay(
            u,
            projectId,
            r.workerId,
            date,
            r.units,
            undefined,
            50,
          );
          copied++;
        } catch {
          // 지급 완료 · 다른 현장은 건너뛴다
        }
      }
      if (copied) await this.budget.check(projectId);
    }
    return { ...(await this.labor(u, projectId, date.slice(0, 7))), copied };
  }

  /* ───────── 출퇴근 QR ───────── */

  private qrUrl(token: string | null) {
    const base = process.env.PORTAL_URL?.replace(/\/$/, '');
    return base && token ? `${base}/w/${token}` : null;
  }

  async qr(projectId: string) {
    const p = await this.lib.project(projectId);
    const [row, pending] = await Promise.all([
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { qrOn: true, qrLabel: true, qrTokenEnc: true },
      }),
      this.prisma.siteStamp.findMany({
        where: { projectId, status: 'PENDING' },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        take: 500,
      }),
    ]);
    return {
      on: row!.qrOn,
      label: row!.qrLabel ?? p.name,
      url: row!.qrOn ? this.qrUrl(decryptField(row!.qrTokenEnc)) : null,
      portal: !!process.env.PORTAL_URL,
      pending: pending.map((s) => ({
        id: s.id,
        date: iso(s.date),
        name: s.name,
        trade: s.trade,
        in: s.inAt?.toISOString() ?? null,
        out: s.outAt?.toISOString() ?? null,
      })),
    };
  }

  async setQr(u: AuthUser, projectId: string, d: QrSetDto) {
    await this.lib.project(projectId);
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { qrTokenHash: true },
    });
    const token =
      d.regenerate || (d.on && !p?.qrTokenHash) ? randomToken() : null;
    await this.prisma.project.update({
      where: { id: projectId },
      data: {
        qrOn: d.on,
        qrLabel: d.label === undefined ? undefined : d.label.trim() || null,
        ...(token
          ? { qrTokenHash: sha256(token), qrTokenEnc: encryptField(token) }
          : {}),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'site.qr',
      target: 'Project',
      targetId: projectId,
      diff: { on: d.on, regenerate: !!d.regenerate },
    });
    return this.qr(projectId);
  }

  /** 대기 기록을 출근부로 (units 0 이면 빼기만) */
  async confirm(u: AuthUser, projectId: string, rows: QrRowDto[]) {
    await this.lib.project(projectId);
    const stamps = await this.prisma.siteStamp.findMany({
      where: {
        id: { in: rows.map((r) => r.id) },
        projectId,
        status: 'PENDING',
      },
    });
    const failed: { id: string; why: string }[] = [];
    for (const r of rows) {
      const s = stamps.find((x) => x.id === r.id);
      if (!s) continue;
      if (!r.units) {
        await this.prisma.siteStamp.update({
          where: { id: s.id },
          data: { status: 'DROPPED' },
        });
        continue;
      }
      try {
        const w = await this.workerByName(u, s.name, s.trade ?? undefined);
        await this.setDay(u, projectId, w.id, iso(s.date), r.units);
        await this.prisma.siteStamp.update({
          where: { id: s.id },
          data: { status: 'DONE' },
        });
      } catch (e) {
        failed.push({ id: s.id, why: (e as Error).message });
      }
    }
    if (rows.some((r) => r.units)) await this.budget.check(projectId);
    return { ...(await this.qr(projectId)), failed };
  }

  /* 작업자 화면 (landing /w/:token, 로그인 없음). 현장 이름 말고는 보여 주지 않는다 */

  private async byToken(token: string) {
    const p = await this.prisma.project.findFirst({
      where: { qrTokenHash: sha256(token), qrOn: true, deletedAt: null },
      select: { id: true, name: true, qrLabel: true },
    });
    if (!p)
      throw new NotFoundException(
        'QR 이 꺼져 있거나 바뀌었어요. 현장 담당자에게 물어봐 주세요.',
      );
    return p;
  }

  async publicQr(token: string) {
    const p = await this.byToken(token);
    return { label: p.qrLabel ?? p.name, date: kstToday() };
  }

  async stamp(token: string, d: StampDto) {
    const p = await this.byToken(token);
    const date = day(kstToday());
    const name = d.name.trim().replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('이름을 적어 주세요.');
    const today = await this.prisma.siteStamp.count({
      where: { projectId: p.id, date },
    });
    if (today >= 300)
      throw new BadRequestException(
        '오늘은 더 남길 수 없어요. 현장 담당자에게 말해 주세요.',
      );
    const now = new Date();
    const was = await this.prisma.siteStamp.findFirst({
      where: { projectId: p.id, date, name, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
    const data: Prisma.SiteStampUncheckedUpdateInput =
      d.act === 'in' ? { inAt: was?.inAt ?? now } : { outAt: now };
    if (was)
      await this.prisma.siteStamp.update({
        where: { id: was.id },
        data: { ...data, trade: d.trade?.trim() || was.trade },
      });
    else
      await this.prisma.siteStamp.create({
        data: {
          projectId: p.id,
          date,
          name,
          trade: d.trade?.trim() || null,
          inAt: d.act === 'in' ? now : null,
          outAt: d.act === 'out' ? now : null,
        },
      });
    return { at: now.toISOString() };
  }

  /* ───────── A/S 추가 항목 ───────── */

  async asExtras(ids: string[]) {
    const ts = await this.prisma.asTicket.findMany({
      where: { id: { in: ids } },
      select: { id: true, extra: true },
    });
    return Object.fromEntries(
      ts.map((t) => [t.id, (t.extra as object | null) ?? {}]),
    );
  }

  private async ticket(id: string) {
    const t = await this.prisma.asTicket.findUnique({
      where: { id },
      select: { id: true, extra: true },
    });
    if (!t) throw new NotFoundException('A/S 를 찾지 못했어요.');
    return {
      id: t.id,
      extra: (t.extra as Record<string, unknown> | null) ?? {},
    };
  }

  async setAsExtra(u: AuthUser, id: string, d: AsExtraDto) {
    const t = await this.ticket(id);
    // visitDate 는 방문 일정(AsTicket.visitAt)이 이미 가진다. 사무실 달력에도 A/S 방문 일정으로 올린다
    const { visitDate, ...rest } = d;
    const next = { ...t.extra };
    for (const [k, v] of Object.entries(rest))
      if (v !== undefined)
        next[k] = typeof v === 'string' ? v.trim() || null : v;
    await this.prisma.asTicket.update({
      where: { id },
      data: { extra: next as Prisma.InputJsonValue },
    });
    if (visitDate !== undefined)
      await this.asVisitEvent(u, id, visitDate, next.visitTime);
    await this.audit.log({
      actor: u,
      action: 'as.extra',
      target: 'AsTicket',
      targetId: id,
    });
    return next;
  }

  /** A/S 방문 일정을 사무실 달력(OfficeEvent, refType as)에 맞춘다. 날짜를 지우면 일정도 지운다 */
  private async asVisitEvent(
    u: AuthUser,
    id: string,
    date: string | null,
    time: unknown,
  ) {
    const was = await this.prisma.officeEvent.findFirst({
      where: { refType: 'as', refId: id },
      select: { id: true },
    });
    if (!date) {
      if (was) await this.prisma.officeEvent.delete({ where: { id: was.id } });
      return;
    }
    const a = await this.prisma.asTicket.findUnique({
      where: { id },
      select: { title: true, projectId: true, assigneeId: true },
    });
    if (!a) return;
    const hm =
      typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
        ? time
        : null;
    const data = {
      title: `[A/S] ${a.title}`.slice(0, 80),
      date: day(date),
      time: hm,
      tag: 'A/S',
      projectId: a.projectId,
      assigneeIds: a.assigneeId ? [a.assigneeId] : [],
      allStaff: !a.assigneeId,
    };
    if (was)
      await this.prisma.officeEvent.update({ where: { id: was.id }, data });
    else
      await this.prisma.officeEvent.create({
        data: { ...data, refType: 'as', refId: id, by: u.id },
      });
  }

  async addAsNote(u: AuthUser, id: string, text: string) {
    const t = await this.ticket(id);
    const notes = Array.isArray(t.extra.notes)
      ? (t.extra.notes as unknown[])
      : [];
    const next = {
      ...t.extra,
      notes: [
        ...notes,
        {
          id: randomToken().slice(0, 12),
          at: new Date().toISOString(),
          by: u.name,
          text: text.trim(),
        },
      ].slice(-200),
    };
    await this.prisma.asTicket.update({
      where: { id },
      data: { extra: next as Prisma.InputJsonValue },
    });
    return next;
  }
}
