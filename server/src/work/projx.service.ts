import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  estimateTotals,
  PROJECT_STATE_KEYS,
  PROJECT_STATES,
  PROJX_COPY_DEFAULT,
  PROJX_TABS,
  projectState,
  TRASH_DAYS,
  type ProjectStateKey,
  type ProjxCopyConfig,
  type ProjxTabConfig,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import { syncDueDates } from '../interior/billing.service';
import type { AuthUser } from '../auth/auth.types';
import { decryptField, encryptField } from '../common/crypto';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type { PxCopyDto, PxQuickDto, PxSaveDto, PxTabsDto } from './projx.dto';

const KEY = {
  labels: 'projx.labels',
  tabs: 'projx.tabs',
  copy: 'projx.copy',
  asMonths: 'projx.asMonths',
  pins: (userId: string) => `projx.pins.${userId}`,
};

const DAY_MS = 86_400_000;
const day = (v: string | null | undefined) =>
  v === undefined
    ? undefined
    : v === null
      ? null
      : new Date(`${v.slice(0, 10)}T00:00:00Z`);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const enc = (v: string | null | undefined) =>
  v === undefined ? undefined : v ? encryptField(v) : null;
/** '34평' · '34' → 34. 숫자가 없으면 null */
const pyeong = (v: string | null | undefined) => {
  if (v === undefined) return undefined;
  const m = v ? /\d+/.exec(v) : null;
  return m ? Math.min(2000, Number(m[0])) : null;
};

const include = {
  lead: { select: { id: true, name: true } },
  estimate: { select: { id: true, no: true, version: true } },
} satisfies Prisma.ProjectInclude;
type Row = Prisma.ProjectGetPayload<{ include: typeof include }>;

/**
 * 프로젝트 화면(admin projx-*). 현장 한 곳의 목록 · 상세 · 만들기 · 고치기 · 휴지통 · 고정 · 회사 설정.
 * 상태는 화면의 여섯 가지(PROJECT_STATES)로 주고받고, DB 에는 그 write 값으로 둔다.
 */
@Injectable()
export class ProjxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  /* ───────── 모양 ───────── */

  private async staffNames(ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const us = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(us.map((u) => [u.id, u.name]));
  }

  private shape(p: Row, names: Map<string, string>) {
    let extra: { name: string; phone: string }[] = [];
    try {
      extra = p.extraCustomers
        ? (JSON.parse(decryptField(p.extraCustomers) ?? '[]') as typeof extra)
        : [];
    } catch {
      extra = [];
    }
    return {
      id: p.id,
      leadId: p.leadId,
      name: p.name,
      alias: p.alias,
      status: p.status,
      state: projectState(p.status),
      colorKey: p.colorKey,
      situationMemo: p.situationMemo,
      customerName: p.customerName ?? p.lead?.name ?? null,
      customerPhone: decryptField(p.customerPhone),
      customerEmail: p.customerEmail,
      extraCustomers: extra,
      managerIds: p.managerIds,
      managers: p.managerIds
        .filter((id) => names.has(id))
        .map((id) => ({ id, name: names.get(id)! })),
      doorCode: decryptField(p.doorCode),
      source: p.source,
      expectedAmount: p.expectedAmount,
      siteInfo: p.siteInfo,
      asMonths: p.asMonths,
      address: p.address,
      areaPyeong: p.areaPyeong,
      areaText: p.areaPyeong != null ? `${p.areaPyeong}평` : null,
      contractAmount: p.contractAmount,
      contractDate: iso(p.contractDate),
      startDate: iso(p.startDate),
      endDate: iso(p.endDate),
      completedOn: iso(p.completedOn),
      notifyOn: false,
      estimate: p.estimate,
      lead: p.lead,
      createdAt: p.createdAt.toISOString(),
      deletedAt: p.deletedAt?.toISOString() ?? null,
      deletedBy: p.deletedBy,
    };
  }

  private async shapeAll(rows: Row[]) {
    const names = await this.staffNames([
      ...new Set(rows.flatMap((r) => r.managerIds)),
    ]);
    return rows.map((r) => this.shape(r, names));
  }

  private async row(id: string, deleted = false) {
    const p = await this.prisma.project.findUnique({ where: { id }, include });
    if (!p || !!p.deletedAt !== deleted)
      throw new NotFoundException('현장을 찾지 못했어요.');
    return p;
  }

  private async setting<T>(key: string, fallback: T): Promise<T> {
    const s = await this.prisma.setting.findUnique({ where: { key } });
    return (s?.value as T | undefined) ?? fallback;
  }

  private async put(u: AuthUser, key: string, value: unknown) {
    const v = value as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: v, updatedBy: u.id },
      update: { value: v, updatedBy: u.id },
    });
  }

  /* ───────── 목록 · 상세 ───────── */

  async list() {
    const rows = await this.prisma.project.findMany({
      where: { deletedAt: null },
      include,
      orderBy: [
        { startDate: { sort: 'desc', nulls: 'first' } },
        { createdAt: 'desc' },
      ],
      take: 1000,
    });
    return { rows: await this.shapeAll(rows), labels: await this.labels() };
  }

  async get(u: AuthUser, id: string) {
    const p = await this.row(id);
    const [[base], paid, pins, photo, est] = await Promise.all([
      this.shapeAll([p]),
      this.prisma.payment.aggregate({
        where: { projectId: id },
        _sum: { amount: true },
      }),
      this.pins(u),
      this.prisma.sitePhoto.findFirst({
        where: { projectId: id },
        orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }],
        select: { file: { select: { id: true, key: true } } },
      }),
      p.leadId
        ? this.prisma.estimate.findFirst({
            where: { leadId: p.leadId },
            orderBy: [{ createdAt: 'desc' }],
            select: {
              id: true,
              no: true,
              version: true,
              status: true,
              discountPct: true,
              items: { select: { qty: true, price: true } },
            },
          })
        : null,
    ]);
    const photoUrl = photo
      ? ((await this.files.urls([photo.file]))[photo.file.id] ?? null)
      : null;
    return {
      ...base,
      paid: paid._sum.amount ?? 0,
      pinned: pins.includes(id),
      photoUrl,
      latestEstimate: est
        ? {
            id: est.id,
            no: est.no,
            version: est.version,
            status: est.status,
            total: estimateTotals(est.items, est.discountPct).total,
          }
        : null,
    };
  }

  /* ───────── 만들기 · 고치기 ───────── */

  private data(d: PxSaveDto) {
    const managerIds = d.managerIds?.filter(Boolean);
    return {
      name: d.name?.trim(),
      alias: d.alias === undefined ? undefined : d.alias?.trim() || null,
      status: d.state === undefined ? undefined : PROJECT_STATES[d.state].write,
      colorKey: d.colorKey,
      situationMemo: d.situationMemo,
      customerName: d.customerName,
      customerPhone: enc(d.customerPhone),
      customerEmail: d.customerEmail,
      extraCustomers:
        d.extraCustomers === undefined
          ? undefined
          : d.extraCustomers.length
            ? encryptField(JSON.stringify(d.extraCustomers))
            : null,
      managerIds,
      managerId: managerIds === undefined ? undefined : (managerIds[0] ?? null),
      doorCode: enc(d.doorCode),
      source: d.source,
      expectedAmount: d.expectedAmount,
      siteInfo: d.siteInfo,
      asMonths: d.asMonths,
      address: d.address,
      areaPyeong: pyeong(d.areaText),
      contractDate: day(d.contractDate),
      startDate: day(d.startDate),
      endDate: day(d.endDate),
      completedOn: day(d.completedOn),
    } satisfies Prisma.ProjectUncheckedUpdateInput;
  }

  async create(u: AuthUser, d: PxSaveDto) {
    if (!d.name?.trim())
      throw new BadRequestException('현장 이름을 적어 주세요.');
    const asMonths = d.asMonths ?? (await this.setting(KEY.asMonths, 12));
    const p = await this.prisma.project.create({
      data: {
        ...this.data({ ...d, asMonths }),
        name: d.name.trim(),
        status: PROJECT_STATES[d.state ?? 'PLANNED'].write,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'project.create',
      target: 'Project',
      targetId: p.id,
    });
    return this.get(u, p.id);
  }

  async quick(u: AuthUser, d: PxQuickDto) {
    return this.create(u, {
      name: d.name,
      customerName: d.customerName || null,
      customerPhone: d.customerPhone || null,
      completedOn: d.completedOn ?? null,
      endDate: d.completedOn ?? null,
      state: d.completedOn ? 'COMPLETED' : 'PLANNED',
    });
  }

  async update(u: AuthUser, id: string, d: PxSaveDto) {
    await this.row(id);
    if (d.name !== undefined && !d.name.trim())
      throw new BadRequestException('현장 이름을 적어 주세요.');
    const p = await this.prisma.project.update({
      where: { id },
      data: this.data(d),
      select: { id: true, contractDate: true, startDate: true, endDate: true },
    });
    // 계약 · 착공 · 준공일이 바뀌면 규칙이 있는 수금 회차 예정일도 다시 맞춘다
    if (
      d.contractDate !== undefined ||
      d.startDate !== undefined ||
      d.endDate !== undefined
    )
      await syncDueDates(this.prisma, p);
    await this.audit.log({
      actor: u,
      action: 'project.update',
      target: 'Project',
      targetId: id,
      diff: {
        ...d,
        customerPhone: d.customerPhone ? '(바뀜)' : d.customerPhone,
        doorCode: d.doorCode ? '(바뀜)' : d.doorCode,
        extraCustomers: d.extraCustomers ? '(바뀜)' : undefined,
      },
    });
    return this.get(u, id);
  }

  /* ───────── 휴지통 ───────── */

  async remove(u: AuthUser, id: string) {
    await this.row(id);
    await this.prisma.project.update({
      where: { id },
      data: { deletedAt: new Date(), deletedBy: u.name },
    });
    await this.audit.log({
      actor: u,
      action: 'project.trash',
      target: 'Project',
      targetId: id,
    });
    return { ok: true };
  }

  /** 30일 지난 것은 볼 때 지운다 */
  async trash() {
    const cut = new Date(Date.now() - TRASH_DAYS * DAY_MS);
    await this.prisma.project.deleteMany({ where: { deletedAt: { lt: cut } } });
    const rows = await this.prisma.project.findMany({
      where: { deletedAt: { not: null } },
      include,
      orderBy: { deletedAt: 'desc' },
    });
    return (await this.shapeAll(rows)).map((r, i) => ({
      ...r,
      daysLeft: Math.max(
        0,
        TRASH_DAYS -
          Math.floor((Date.now() - rows[i].deletedAt!.getTime()) / DAY_MS),
      ),
    }));
  }

  async restore(u: AuthUser, id: string) {
    await this.row(id, true);
    await this.prisma.project.update({
      where: { id },
      data: { deletedAt: null, deletedBy: null },
    });
    await this.audit.log({
      actor: u,
      action: 'project.restore',
      target: 'Project',
      targetId: id,
    });
    return this.get(u, id);
  }

  async purge(u: AuthUser, id: string) {
    await this.row(id, true);
    await this.prisma.project.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'project.purge',
      target: 'Project',
      targetId: id,
    });
    return { ok: true };
  }

  async emptyTrash(u: AuthUser) {
    const r = await this.prisma.project.deleteMany({
      where: { deletedAt: { not: null } },
    });
    await this.audit.log({
      actor: u,
      action: 'project.purge',
      target: 'Project',
      diff: { count: r.count },
    });
    return { ok: true, count: r.count };
  }

  /* ───────── 고정 (사람마다) ───────── */

  async pins(u: AuthUser) {
    return this.setting<string[]>(KEY.pins(u.id), []);
  }

  async pin(u: AuthUser, id: string, on: boolean) {
    await this.row(id);
    const now = (await this.pins(u)).filter((x) => x !== id);
    const next = on ? [id, ...now].slice(0, 50) : now;
    await this.put(u, KEY.pins(u.id), next);
    return next;
  }

  /* ───────── 수금 요약 (출력 · 영수증) ───────── */

  async money(id: string) {
    await this.row(id);
    const [pays, ms] = await Promise.all([
      this.prisma.payment.findMany({
        where: { projectId: id },
        orderBy: { paidAt: 'asc' },
        include: { milestone: { select: { label: true } } },
      }),
      this.prisma.paymentMilestone.findMany({
        where: { projectId: id },
        orderBy: { sort: 'asc' },
        include: { payments: { select: { amount: true } } },
      }),
    ]);
    return {
      paid: pays.map((p) => ({
        id: p.id,
        date: iso(p.paidAt),
        label: p.milestone?.label ?? p.memo ?? '입금',
        amount: p.amount,
        method: p.method,
      })),
      due: ms
        .map((m) => ({
          id: m.id,
          date: iso(m.dueDate),
          label: m.label,
          amount: m.amount - m.payments.reduce((a, x) => a + x.amount, 0),
        }))
        .filter((m) => m.amount > 0),
    };
  }

  /* ───────── 회사 설정 ───────── */

  async labels() {
    const saved = await this.setting<Record<string, string>>(KEY.labels, {});
    return Object.fromEntries(
      PROJECT_STATE_KEYS.map((k) => [
        k,
        saved[k]?.trim() || PROJECT_STATES[k].label,
      ]),
    ) as Record<ProjectStateKey, string>;
  }

  async config() {
    const [labels, tabs, copy, asMonths, staff] = await Promise.all([
      this.labels(),
      this.setting<ProjxTabConfig>(KEY.tabs, {
        order: PROJX_TABS.map((t) => t.key),
        off: [],
        sub: {},
      }),
      this.setting<ProjxCopyConfig>(KEY.copy, PROJX_COPY_DEFAULT),
      this.setting<number>(KEY.asMonths, 12),
      this.prisma.user.findMany({
        where: { active: true, kind: { in: ['ADMIN', 'STAFF'] } },
        select: { id: true, name: true, kind: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    // 직무 · 직급은 팀 관리(StaffProfile). 없으면 대표 계정은 대표, 직원은 팀원
    const profs = await this.prisma.staffProfile.findMany({
      where: { userId: { in: staff.map((s) => s.id) } },
      select: { userId: true, jobRole: true, orgRole: true, sort: true },
    });
    const pm = new Map(profs.map((p) => [p.userId, p]));
    const rows = staff
      .map((s) => {
        const p = pm.get(s.id);
        return {
          id: s.id,
          name: s.name,
          jobRole: p?.jobRole ?? null,
          orgRole: s.kind === 'ADMIN' ? 'OWNER' : (p?.orgRole ?? 'MEMBER'),
          sort: p?.sort ?? 1_000_000,
        };
      })
      .sort((a, b) => a.sort - b.sort)
      .map(({ sort: _s, ...r }) => r);
    return {
      labels,
      tabs,
      copy,
      asMonths,
      staff: rows,
    };
  }

  async setLabels(u: AuthUser, labels: Record<string, string>) {
    const clean: Record<string, string> = {};
    for (const k of PROJECT_STATE_KEYS) {
      const v = String(labels[k] ?? '')
        .trim()
        .slice(0, 10);
      if (v) clean[k] = v;
    }
    await this.put(u, KEY.labels, clean);
    return this.labels();
  }

  async setTabs(u: AuthUser, d: PxTabsDto) {
    const known = new Set<string>(PROJX_TABS.map((t) => t.key));
    const order = [...new Set(d.order.filter((k) => known.has(k)))];
    for (const k of known) if (!order.includes(k)) order.push(k);
    const fixed = new Set<string>(
      PROJX_TABS.filter((t) => 'fixed' in t && t.fixed).map((t) => t.key),
    );
    const tabs: ProjxTabConfig = {
      order,
      off: d.off.filter((k) => known.has(k) && !fixed.has(k)),
      sub: Object.fromEntries(
        Object.entries(d.sub)
          .filter(([k, v]) => known.has(k) && Array.isArray(v))
          .map(([k, v]) => [k, v.map(String).slice(0, 20)]),
      ),
    };
    await this.put(u, KEY.tabs, tabs);
    return tabs;
  }

  async setCopy(u: AuthUser, d: PxCopyDto) {
    const now = await this.setting<ProjxCopyConfig>(
      KEY.copy,
      PROJX_COPY_DEFAULT,
    );
    const copy: ProjxCopyConfig = {
      site: d.site ?? now.site,
      sched: d.sched ?? now.sched,
    };
    await this.put(u, KEY.copy, copy);
    return copy;
  }

  async setAs(u: AuthUser, months: number) {
    await this.put(u, KEY.asMonths, months);
    return { months };
  }
}
