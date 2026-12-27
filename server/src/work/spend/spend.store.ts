import { Injectable } from '@nestjs/common';
import type { Prisma, SpendEntry } from '@prisma/client';
import {
  teamPermDefault,
  teamPermResolve,
  type TeamPermMap,
} from '@the-besir/shared';
import { isFullAccess, type AuthUser } from '../../auth/auth.types';
import { decryptField } from '../../common/crypto';
import { FilesService } from '../../files/files.service';
import { PrismaService } from '../../prisma/prisma.service';
import { day, iso } from '../work-lib';

/** Setting 표에 두는 지출 관리 설정 */
export const SK = {
  opts: 'spend.opts',
  cards: 'spend.cards',
  trades: 'spend.trades',
  memory: 'spend.memory',
  /** 업체 종류(협력팀 · 거래처). Vendor 에 칸이 없어 여기에 둔다 (팀 관리 쪽 칸이 생기면 그쪽으로) */
  vendorKind: 'spend.vendorKind',
  incomeCats: 'spend.incomeCats',
  priceAlias: 'spend.priceAlias',
} as const;

export interface SpendOpts {
  paySchedule: boolean;
  invoice: boolean;
}
export interface SpendCard {
  id: string;
  label: string;
  active: boolean;
  isDefault: boolean;
}
export interface Line {
  ref: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  cost: number | null;
}
export interface WorkerStored {
  name: string;
  accountEnc: string | null;
  days: number;
  rate: number;
  meal: number;
  fare: number;
}

/** 현장 지출(Expense + 덧붙임)과 사무실 지출(SpendEntry)을 한 모양으로 */
export interface Rec {
  id: string;
  office: boolean;
  projectId: string | null;
  project: {
    id: string;
    name: string;
    status: string;
    colorKey: string | null;
  } | null;
  date: string;
  usedOn: string | null;
  payDue: string | null;
  trade: string;
  vendorId: string | null;
  vendorName: string | null;
  item: string;
  /** 저장된 금액 (환불이면 음수) */
  amount: number;
  status: string;
  paidAt: string | null;
  method: string | null;
  memo: string | null;
  evidence: string | null;
  requestedBy: string | null;
  lines: Line[];
  receipt: unknown;
  receiptIssue: boolean;
  finish: { id: string; name: string; space: string } | null;
  files: {
    id: string;
    kind: string;
    fileId: string;
    name: string;
    mime: string;
    key: string;
  }[];
  createdAt: Date;
  kind: string;
  payeeName: string | null;
  accountEnc: string | null;
  cardAlias: string | null;
  vatType: string | null;
  refund: boolean;
  points: number | null;
  invoiceOn: boolean;
  isPrivate: boolean;
  deduct: string | null;
  bear: boolean;
  tax: number | null;
  net: number | null;
  workers: WorkerStored[];
  splitGroup: string | null;
  splitLabel: string | null;
  recurringId: string | null;
  src: string | null;
  auto: boolean;
}

export interface Who {
  full: boolean;
  cost: boolean;
  write: boolean;
  /** 프로젝트 손익 · 비공개 지출 */
  pnl: boolean;
  /** 정산 탭 */
  settle: boolean;
  can: (key: string) => boolean;
}

const expInclude = {
  project: {
    select: { id: true, name: true, status: true, colorKey: true },
  },
  vendor: { select: { id: true, name: true } },
  files: {
    include: {
      file: { select: { id: true, key: true, name: true, mime: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
  finish: { select: { id: true, name: true, space: true } },
} satisfies Prisma.ExpenseInclude;
type ExpRow = Prisma.ExpenseGetPayload<{ include: typeof expInclude }>;

export interface LoadQ {
  ids?: string[];
  projectId?: string;
  projectIds?: string[];
  /** true: 사무실만 · false: 현장만 · 없음: 둘 다 */
  office?: boolean;
  from?: string;
  to?: string;
}

const asLines = (v: unknown): Line[] =>
  Array.isArray(v)
    ? (v as Partial<Line>[]).map((l, i) => ({
        ref: l.ref ?? `m:${i}`,
        name: l.name ?? '',
        spec: l.spec ?? null,
        unit: l.unit ?? '개',
        qty: Number(l.qty ?? 0),
        cost: l.cost == null ? null : Number(l.cost),
      }))
    : [];
const asWorkers = (v: unknown): WorkerStored[] =>
  Array.isArray(v) ? (v as WorkerStored[]) : [];

/**
 * 지출 관리의 자료 층: 권한 · 설정 · 지출 불러오기 · 화면 모양(SpendRow).
 * 현장 지출은 Expense 가 본체이고 SpendEntry(id 같음)가 덧붙임, 사무실 지출은 SpendEntry(office) 가 본체다.
 */
@Injectable()
export class SpendStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) {}

  /* ───────── 권한 ───────── */

  async who(u: AuthUser): Promise<Who> {
    const full = isFullAccess(u.kind);
    let perms: TeamPermMap | null = null;
    if (!full) {
      const sp = await this.prisma.staffProfile.findUnique({
        where: { userId: u.id },
        select: { perms: true, orgRole: true },
      });
      if (sp?.perms && typeof sp.perms === 'object')
        perms = teamPermResolve({
          ...teamPermDefault(sp.orgRole),
          ...(sp.perms as TeamPermMap),
        });
    }
    // 팀 권한이 없으면 막지 않는다 (메뉴 권한만 본다)
    const can = (k: string) => full || !perms || perms[k] !== false;
    return {
      full,
      cost: u.canSeeCost,
      write: full || (u.access.exp === 'WRITE' && can('exp.edit')),
      pnl: u.canSeeCost && can('settle.pnl'),
      // 팀 권한이 있으면 그 값, 없으면 원가 열람 권한으로 (화면의 탭 규칙과 같다)
      settle: full || (perms ? perms['settle.tab'] !== false : u.canSeeCost),
      can,
    };
  }

  /* ───────── 설정 ───────── */

  async setting<T>(key: string, fallback: T): Promise<T> {
    const s = await this.prisma.setting.findUnique({ where: { key } });
    return (s?.value as T | undefined) ?? fallback;
  }

  async put(u: AuthUser, key: string, value: unknown) {
    const v = value as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: v, updatedBy: u.id },
      update: { value: v, updatedBy: u.id },
    });
  }

  async opts(): Promise<SpendOpts> {
    const o = await this.setting<Partial<SpendOpts>>(SK.opts, {});
    return { paySchedule: !!o.paySchedule, invoice: !!o.invoice };
  }

  /** 거래처 구분: 팀 관리의 VendorExtra 가 기준이고, 예전 Setting 값은 보조로만 읽어요 */
  async vendorKinds() {
    const [old, rows] = await Promise.all([
      this.setting<Record<string, string>>(SK.vendorKind, {}),
      this.prisma.vendorExtra.findMany({
        select: { vendorId: true, kind: true },
      }),
    ]);
    const out: Record<string, string> = { ...old };
    for (const r of rows) out[r.vendorId] = r.kind;
    return out;
  }

  /* ───────── 불러오기 ───────── */

  async load(q: LoadQ = {}): Promise<Rec[]> {
    const date =
      q.from || q.to
        ? {
            ...(q.from ? { gte: day(q.from) } : {}),
            ...(q.to ? { lte: day(q.to) } : {}),
          }
        : undefined;
    const [exps, offs] = await Promise.all([
      q.office === true
        ? Promise.resolve([] as ExpRow[])
        : this.prisma.expense.findMany({
            where: {
              project: { deletedAt: null },
              ...(q.ids ? { id: { in: q.ids } } : {}),
              ...(q.projectId ? { projectId: q.projectId } : {}),
              ...(q.projectIds ? { projectId: { in: q.projectIds } } : {}),
              ...(date ? { date } : {}),
            },
            include: expInclude,
            orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
            take: 20_000,
          }),
      q.office === false || q.projectId || q.projectIds
        ? Promise.resolve([] as SpendEntry[])
        : this.prisma.spendEntry.findMany({
            where: {
              office: true,
              ...(q.ids ? { id: { in: q.ids } } : {}),
              ...(date ? { date } : {}),
            },
            orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
            take: 20_000,
          }),
    ]);
    const metas = exps.length
      ? await this.prisma.spendEntry.findMany({
          where: { id: { in: exps.map((e) => e.id) } },
        })
      : [];
    const byId = new Map(metas.map((m) => [m.id, m]));
    const offFiles = offs.length
      ? await this.prisma.spendFile.findMany({
          where: { entryId: { in: offs.map((o) => o.id) } },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const fileObjs = offFiles.length
      ? await this.prisma.fileObject.findMany({
          where: { id: { in: offFiles.map((f) => f.fileId) } },
          select: { id: true, key: true, name: true, mime: true },
        })
      : [];
    const fo = new Map(fileObjs.map((f) => [f.id, f]));
    const vIds = [
      ...new Set(offs.map((o) => o.vendorId).filter((x): x is string => !!x)),
    ];
    const vendors = vIds.length
      ? await this.prisma.vendor.findMany({
          where: { id: { in: vIds } },
          select: { id: true, name: true },
        })
      : [];
    const vn = new Map(vendors.map((v) => [v.id, v.name]));

    const out: Rec[] = exps.map((e) => this.fromExpense(e, byId.get(e.id)));
    for (const o of offs)
      out.push(
        this.fromOffice(
          o,
          o.vendorId ? (vn.get(o.vendorId) ?? null) : null,
          offFiles
            .filter((f) => f.entryId === o.id)
            .flatMap((f) => {
              const x = fo.get(f.fileId);
              return x
                ? [
                    {
                      id: f.id,
                      kind: f.kind,
                      fileId: f.fileId,
                      name: x.name,
                      mime: x.mime,
                      key: x.key,
                    },
                  ]
                : [];
            }),
        ),
      );
    return out;
  }

  private extras(m: SpendEntry | undefined | null) {
    return {
      kind: m?.kind ?? '자재',
      payeeName: m?.payeeName ?? null,
      accountEnc: m?.accountEnc ?? null,
      cardAlias: m?.cardAlias ?? null,
      vatType: m?.vatType ?? null,
      refund: m?.refund ?? false,
      points: m?.points ?? null,
      invoiceOn: m?.invoiceOn ?? false,
      isPrivate: m?.isPrivate ?? false,
      deduct: m?.deduct ?? null,
      bear: m?.bear ?? false,
      tax: m?.tax ?? null,
      net: m?.net ?? null,
      workers: asWorkers(m?.workers),
      splitGroup: m?.splitGroup ?? null,
      splitLabel: m?.splitLabel ?? null,
      recurringId: m?.recurringId ?? null,
      src: m?.src ?? null,
      auto: m?.auto ?? false,
    };
  }

  private fromExpense(e: ExpRow, m: SpendEntry | undefined): Rec {
    return {
      id: e.id,
      office: false,
      projectId: e.projectId,
      project: e.project,
      date: iso(e.date),
      usedOn: e.needBy ? iso(e.needBy) : null,
      payDue: e.payDue ? iso(e.payDue) : null,
      trade: e.trade,
      vendorId: e.vendorId,
      vendorName: e.vendor?.name ?? null,
      item: e.item,
      amount: e.amount,
      status: e.status,
      paidAt: e.paidAt ? iso(e.paidAt) : null,
      method: e.method,
      memo: e.memo,
      evidence: e.evidence,
      requestedBy: e.requestedBy,
      lines: asLines(e.lines),
      receipt: e.receipt ?? null,
      receiptIssue: e.receiptIssue,
      finish: e.finish,
      files: e.files.map((f) => ({
        id: f.id,
        kind: f.kind,
        fileId: f.fileId,
        name: f.file.name,
        mime: f.file.mime,
        key: f.file.key,
      })),
      createdAt: e.createdAt,
      ...this.extras(m),
    };
  }

  private fromOffice(
    o: SpendEntry,
    vendorName: string | null,
    files: Rec['files'],
  ): Rec {
    return {
      id: o.id,
      office: true,
      projectId: null,
      project: null,
      date: o.date ? iso(o.date) : iso(o.createdAt),
      usedOn: o.usedOn ? iso(o.usedOn) : null,
      payDue: o.payDue ? iso(o.payDue) : null,
      trade: o.trade ?? '',
      vendorId: o.vendorId,
      vendorName,
      item: o.item ?? '',
      amount: o.amount ?? 0,
      status: o.status ?? 'RECEIVED',
      paidAt: o.paidAt ? iso(o.paidAt) : null,
      method: o.method,
      memo: o.memo,
      evidence: o.evidence,
      requestedBy: o.requestedBy,
      lines: asLines(o.lines),
      receipt: null,
      receiptIssue: false,
      finish: null,
      files,
      createdAt: o.createdAt,
      ...this.extras(o),
    };
  }

  /* ───────── 보이는 범위 · 화면 모양 ───────── */

  /** 비공개 지출은 프로젝트 손익 권한이 있거나 적은 사람만 본다 */
  visible(u: AuthUser, w: Who, r: Rec) {
    return !r.isPrivate || w.pnl || r.requestedBy === u.id;
  }

  /** 금액은 원가 열람 권한이 있거나 자기가 적은 것만 (기존 발주 · 지출과 같은 규칙) */
  seeAmount(u: AuthUser, r: Rec) {
    return u.canSeeCost || r.requestedBy === u.id;
  }

  async views(u: AuthUser, rows: Rec[]) {
    const urls = await this.files.urls(
      rows.flatMap((r) => r.files.map((f) => ({ id: f.fileId, key: f.key }))),
    );
    const users = await this.names(rows.map((r) => r.requestedBy));
    const kinds = await this.vendorKinds();
    return rows.map((r) => this.view(u, r, urls, users, kinds));
  }

  view(
    u: AuthUser,
    r: Rec,
    urls: Record<string, string | null>,
    users: Record<string, string>,
    kinds: Record<string, string>,
  ) {
    const see = this.seeAmount(u, r);
    const cost = u.canSeeCost;
    const done = r.status === 'PAID';
    const payee = r.vendorName ?? r.payeeName ?? '';
    return {
      id: r.id,
      projectId: r.projectId,
      project: r.project,
      company: r.office,
      date: r.date,
      usedOn: r.usedOn,
      trade: r.trade,
      auto: r.auto,
      kind: r.kind,
      vendorId: r.vendorId,
      vendor: r.vendorId
        ? {
            id: r.vendorId,
            name: r.vendorName ?? '',
            kind: kinds[r.vendorId] ?? 'PARTNER',
          }
        : null,
      payeeName: r.vendorId ? null : r.payeeName,
      payee,
      item: r.item,
      memo: r.memo,
      amount: see ? Math.abs(r.amount) : null,
      signed: see ? r.amount : null,
      refund: r.refund || r.amount < 0,
      points: see ? r.points : null,
      vatType: r.vatType,
      method: r.method,
      cardAlias: r.cardAlias,
      isPrivate: r.isPrivate,
      invoiceOn: r.invoiceOn,
      evidence: r.evidence,
      status: r.status,
      paid: done,
      paidAt: r.paidAt,
      due: r.payDue ?? r.date,
      payDue: r.payDue,
      deduct: (r.deduct as 'tax33' | 'employ09' | null) ?? null,
      bear: r.bear,
      tax: see ? (r.tax ?? 0) : null,
      net: see ? (r.net ?? Math.abs(r.amount)) : null,
      workers: r.workers.map((w) => ({
        name: w.name,
        account: cost ? decryptField(w.accountEnc) : null,
        days: w.days,
        rate: see ? w.rate : 0,
        meal: see ? w.meal : 0,
        fare: see ? w.fare : 0,
      })),
      account: cost ? decryptField(r.accountEnc) : null,
      splitGroup: r.splitGroup,
      splitLabel: r.splitLabel,
      recurringId: r.recurringId,
      src: r.src,
      requestedBy: r.requestedBy,
      requestedByName: r.requestedBy ? (users[r.requestedBy] ?? null) : null,
      lines: r.lines.map((l) => ({ ...l, cost: see ? l.cost : null })),
      // 견적에서 만든 발주 줄(ref 가 m: 로 시작하지 않는다)이 있으면 발주
      isOrder: r.lines.some((l) => !l.ref.startsWith('m:')),
      receipt: r.receipt,
      receiptIssue: r.receiptIssue,
      finish: r.finish,
      files: r.files.map((f) => ({
        id: f.id,
        kind: f.kind,
        fileId: f.fileId,
        name: f.name,
        mime: f.mime,
        url: urls[f.fileId] ?? null,
      })),
      createdAt: r.createdAt.toISOString(),
    };
  }

  async names(ids: (string | null | undefined)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return {} as Record<string, string>;
    const us = await this.prisma.user.findMany({
      where: { id: { in: uniq } },
      select: { id: true, name: true },
    });
    return Object.fromEntries(us.map((x) => [x.id, x.name])) as Record<
      string,
      string
    >;
  }
}

export type SpendRowView = ReturnType<SpendStore['view']>;
