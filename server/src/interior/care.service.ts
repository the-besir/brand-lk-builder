import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CARE_KINDS,
  careDues,
  warrantyRows,
  type CareKind,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 86_400_000;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: string) => new Date(`${v}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (v: string, n: number) =>
  new Date(Date.parse(`${v}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** 준공 뒤 상태 */
const AFTER = ['COMPLETED', 'AFTER_SERVICE'] as const;
/** 처음 만들 때 이보다 오래 지난 연락은 건너뜀으로 */
const STALE_DAYS = 60;

type Db = Pick<PrismaService, 'project' | 'estimateItem'>;

/** 현장 공종: 공정표에 있으면 그것, 없으면 계약 견적의 공종 (하자 보증 표에 쓴다) */
export async function projectTrades(db: Db, projectId: string) {
  const p = await db.project.findUnique({
    where: { id: projectId },
    select: {
      estimateId: true,
      tasks: { select: { trade: true }, orderBy: { sort: 'asc' } },
    },
  });
  if (!p) return [];
  if (p.tasks.length) return p.tasks.map((t) => t.trade);
  if (!p.estimateId) return [];
  const items = await db.estimateItem.findMany({
    where: { estimateId: p.estimateId },
    select: { trade: true },
    orderBy: { sort: 'asc' },
  });
  return items.map((i) => i.trade);
}

/**
 * 사후 관리 (메뉴 as). 준공한 현장마다 한 달 안부 · 1년 점검 제안 · 2년 보증 만료 안내 연락을 할 일로 만들고,
 * 루틴(care.due)이 때가 되면 담당에게 알린다. 문자(care.notice)를 보내면 완료로 바뀐다.
 * 준공일은 준공 확인한 날(completedOn), 없으면 준공 상태 현장의 공사 종료일.
 */
@Injectable()
export class CareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** 한 현장의 연락 할 일을 준공일에 맞춘다 (끝난 건은 그대로) */
  async ensure(projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { status: true, completedOn: true, endDate: true },
    });
    if (!p) return 0;
    const on =
      iso(p.completedOn) ??
      ((AFTER as readonly string[]).includes(p.status) ? iso(p.endDate) : null);
    if (!on) return 0;
    const dues = careDues(
      on,
      warrantyRows(await projectTrades(this.prisma, projectId), on),
    );
    const have = await this.prisma.careTask.findMany({ where: { projectId } });
    let n = 0;
    for (const d of dues) {
      const h = have.find((x) => x.kind === d.kind);
      if (!h) {
        // 오래전에 준공한 현장(옛 데이터)은 지난 연락이 쌓이지 않게 60일 넘게 지난 것을 건너뜀으로 만든다
        const stale = d.dueOn < addDays(kstToday(), -STALE_DAYS);
        await this.prisma.careTask.create({
          data: {
            projectId,
            kind: d.kind,
            dueOn: day(d.dueOn),
            until: d.until ? day(d.until) : null,
            ...(stale && { status: 'SKIPPED', note: '지난 일정이라 건너뜀' }),
          },
        });
        n++;
      } else if (
        h.status === 'OPEN' &&
        (iso(h.dueOn) !== d.dueOn || iso(h.until) !== d.until)
      ) {
        await this.prisma.careTask.update({
          where: { id: h.id },
          data: {
            dueOn: day(d.dueOn),
            until: d.until ? day(d.until) : null,
            notifiedAt: null,
          },
        });
        n++;
      }
    }
    // 이제 해당 없는 연락(예: 2년 보증 공종이 빠짐)은 할 일이면 지운다
    await this.prisma.careTask.deleteMany({
      where: {
        projectId,
        status: 'OPEN',
        kind: { notIn: dues.map((d) => d.kind) },
      },
    });
    return n;
  }

  /** 준공한 현장 모두 맞춘다 (루틴이 돌 때) */
  async ensureAll() {
    const ps = await this.prisma.project.findMany({
      where: {
        OR: [
          { completedOn: { not: null } },
          { status: { in: [...AFTER] }, endDate: { not: null } },
        ],
      },
      select: { id: true },
    });
    let n = 0;
    for (const p of ps) n += await this.ensure(p.id);
    return n;
  }

  /** 때가 됐는데 아직 안 알린 할 일 (루틴이 알리고 notifiedAt 을 적는다) */
  async dueToNotify(today = kstToday()) {
    return this.prisma.careTask.findMany({
      where: { status: 'OPEN', notifiedAt: null, dueOn: { lte: day(today) } },
      select: {
        id: true,
        kind: true,
        dueOn: true,
        project: {
          select: {
            name: true,
            managerId: true,
            lead: { select: { name: true } },
          },
        },
      },
      orderBy: { dueOn: 'asc' },
    });
  }

  async markNotified(ids: string[]) {
    if (!ids.length) return;
    await this.prisma.careTask.updateMany({
      where: { id: { in: ids } },
      data: { notifiedAt: new Date() },
    });
  }

  /** 화면: 30일 안에 할 일(지난 것 포함) · 나중 할 일 · 최근 30일 끝낸 일 */
  async list() {
    const today = kstToday();
    const rows = await this.prisma.careTask.findMany({
      where: {
        OR: [{ status: 'OPEN' }, { doneAt: { gte: day(addDays(today, -30)) } }],
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            address: true,
            completedOn: true,
            endDate: true,
            managerId: true,
            lead: { select: { name: true } },
            manager: { select: { name: true } },
          },
        },
      },
      orderBy: { dueOn: 'asc' },
    });
    const msgs = rows.length
      ? await this.prisma.message.findMany({
          where: { kind: 'care.notice', refId: { in: rows.map((r) => r.id) } },
          select: { refId: true, status: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const users = await this.prisma.user.findMany({
      where: {
        id: {
          in: [
            ...new Set(
              rows.map((r) => r.doneBy).filter((x): x is string => !!x),
            ),
          ],
        },
      },
      select: { id: true, name: true },
    });
    const soon = addDays(today, 30);
    const view = rows.map((r) => {
      const due = iso(r.dueOn)!;
      return {
        id: r.id,
        kind: r.kind as CareKind,
        label: CARE_KINDS[r.kind as CareKind]?.label ?? r.kind,
        dueOn: due,
        until: iso(r.until),
        status: r.status as 'OPEN' | 'DONE' | 'SKIPPED',
        overdue: r.status === 'OPEN' && due < today,
        note: r.note,
        doneAt: r.doneAt?.toISOString() ?? null,
        doneByName: users.find((x) => x.id === r.doneBy)?.name ?? null,
        message: msgs.find((m) => m.refId === r.id)?.status ?? null,
        project: {
          id: r.project.id,
          name: r.project.name,
          address: r.project.address,
          customer: r.project.lead?.name ?? null,
          completedOn: iso(r.project.completedOn ?? r.project.endDate),
          managerName: r.project.manager?.name ?? null,
        },
      };
    });
    return {
      today,
      due: view.filter((v) => v.status === 'OPEN' && v.dueOn <= soon),
      later: view
        .filter((v) => v.status === 'OPEN' && v.dueOn > soon)
        .slice(0, 50),
      done: view
        .filter((v) => v.status !== 'OPEN')
        .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '')),
    };
  }

  /** 끝냄 · 건너뜀 · 다시 할 일로 */
  async setStatus(
    u: AuthUser | null,
    id: string,
    status: 'OPEN' | 'DONE' | 'SKIPPED',
    note?: string,
  ) {
    const t = await this.prisma.careTask.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('사후 관리 할 일을 찾지 못했어요.');
    if (status === t.status && status === 'OPEN')
      throw new BadRequestException('이미 할 일이에요.');
    await this.prisma.careTask.update({
      where: { id },
      data:
        status === 'OPEN'
          ? { status, doneAt: null, doneBy: null }
          : {
              status,
              doneAt: new Date(),
              doneBy: u?.id ?? null,
              note: note?.trim() || t.note,
            },
    });
    await this.audit.log({
      actor: u,
      action: `care.${status.toLowerCase()}`,
      target: 'CareTask',
      targetId: id,
      diff: { kind: t.kind, note: note?.trim() || null },
    });
    return this.list();
  }

  /** 사후 관리 문자를 보냈으면 그 할 일을 끝낸다 (이미 끝났으면 그대로) */
  async markSentDone(id: string, by: string | null) {
    await this.prisma.careTask.updateMany({
      where: { id, status: 'OPEN' },
      data: {
        status: 'DONE',
        doneAt: new Date(),
        doneBy: by,
        note: '안내 문자 보냄',
      },
    });
  }
}
