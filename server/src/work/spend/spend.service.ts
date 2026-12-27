import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BOARD_TRADES,
  EXPENSE_KINDS,
  FALLBACK_TRADE,
  SPEND_KIND_LABEL,
} from '@the-besir/shared';
import { randomUUID } from 'crypto';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { decryptField, encryptField } from '../../common/crypto';
import { FilesService } from '../../files/files.service';
import { BudgetService } from '../../interior/budget.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ProjxService } from '../projx.service';
import { day, iso, kstToday, WorkLib } from '../work-lib';
import type {
  SpendAliasDto,
  SpendBulkDto,
  SpendCardsDto,
  SpendFileDto,
  SpendFilesDto,
  SpendImportDto,
  SpendOptsDto,
  SpendPaidDto,
  SpendProjectDto,
  SpendReceiptDto,
  SpendRecurringDto,
  SpendSaveDto,
  SpendSplitDto,
  SpendTradesDto,
} from './spend.dto';
import { inRange, recurringDue, spendMoney } from './spend.lib';
import {
  SK,
  SpendStore,
  type Line,
  type Rec,
  type SpendCard,
  type Who,
} from './spend.store';

const KINDS = EXPENSE_KINDS as readonly string[];
const json = (v: unknown) =>
  v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue);

interface Extra {
  splitGroup?: string | null;
  splitLabel?: string | null;
  payDue?: string | null;
  recurringId?: string | null;
  /** 금액이 이미 지급 총액이다 (회차 나누기 · 엑셀) */
  gross?: boolean;
}

/**
 * 지출 관리 (메뉴 exp, 화면 spend-*). 현장 지출은 Expense 에 쓰고 덧붙임은 SpendEntry, 사무실 지출은 SpendEntry 에만 쓴다.
 * - 현장 지출은 지출 메뉴를 볼 수 있으면 누구나 적는다. 사무실 지출 · 남의 지출 고치기는 지출 관리 수정 권한(exp WRITE + exp.edit)
 * - 결제 확인(PAID)으로 바꾸기 · 결제 확인된 건 고치기는 원가 열람 권한(기존 발주 · 지출과 같은 규칙)
 * - 금액 · 계좌는 원가 열람 권한이 있거나 자기가 적은 것만 보인다
 */
@Injectable()
export class SpendService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly budget: BudgetService,
    private readonly lib: WorkLib,
    private readonly store: SpendStore,
    private readonly projx: ProjxService,
  ) {}

  /* ───────── 처음 불러오기 ───────── */

  async boot(u: AuthUser) {
    const w = await this.store.who(u);
    await this.catchUp();
    const [opts, cards, custom, memory, projects, vendors, kinds] =
      await Promise.all([
        this.store.opts(),
        this.cards(),
        this.store.setting<string[]>(SK.trades, []),
        this.store.setting<Record<string, { trade: string; kind: string }>>(
          SK.memory,
          {},
        ),
        this.prisma.project.findMany({
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            status: true,
            colorKey: true,
            estimate: { select: { items: { select: { trade: true } } } },
            tasks: { select: { trade: true } },
          },
        }),
        this.prisma.vendor.findMany({
          where: { active: true },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, trade: true, bankAccountEnc: true },
        }),
        this.store.vendorKinds(),
      ]);
    const base = BOARD_TRADES.map((t) => t.name);
    return {
      today: kstToday(),
      opts,
      cards,
      trades: [...base, ...custom.filter((t) => !base.includes(t))],
      customTrades: custom,
      memory,
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        colorKey: p.colorKey,
        trades: [
          ...new Set(
            [
              ...(p.estimate?.items ?? []).map((i) => i.trade),
              ...p.tasks.map((t) => t.trade),
            ].filter((t): t is string => !!t),
          ),
        ],
      })),
      // 지급 형태 · 단가 · 결제수단은 팀 관리(거래처) 쪽 칸이 생기면 채운다
      vendors: vendors.map((v) => ({
        id: v.id,
        name: v.name,
        kind: kinds[v.id] ?? 'PARTNER',
        trade: v.trade,
        trades: [] as string[],
        unitPrice: null,
        payType: null,
        account: u.canSeeCost ? decryptField(v.bankAccountEnc) : null,
        payMethod: '',
        taxOnUs: false,
        unit: '일',
      })),
      canSeeCost: u.canSeeCost,
      canWrite: w.write,
      canAdd: true,
      canAddProject: w.full || u.access.proj === 'WRITE',
    };
  }

  /* ───────── 목록 ───────── */

  async list(u: AuthUser, q: Record<string, string | undefined>) {
    const w = await this.store.who(u);
    await this.catchUp();
    const g = (k: string) => (q[k] ?? '').trim();
    const scope = g('scope');
    let rows = await this.store.load({
      ...(g('projectId') ? { projectId: g('projectId') } : {}),
      ...(scope === 'office' ? { office: true } : {}),
      ...(scope === 'active' || scope === 'done' ? { office: false } : {}),
      from: g('from') || undefined,
      to: g('to') || undefined,
    });
    const done = (r: Rec) =>
      !!r.project && ['COMPLETED', 'AFTER_SERVICE'].includes(r.project.status);
    const method = g('method');
    const kind = g('kind');
    rows = rows.filter(
      (r) =>
        this.store.visible(u, w, r) &&
        (scope !== 'active' || !done(r)) &&
        (scope !== 'done' || done(r)) &&
        (g('pay') !== 'wait' || r.status !== 'PAID') &&
        (g('pay') !== 'done' || r.status === 'PAID') &&
        (!kind ||
          (kind === '기타' ? !KINDS.includes(r.kind) : r.kind === kind)) &&
        (!method || r.method === method || r.cardAlias === method) &&
        (!g('vendorId') || r.vendorId === g('vendorId')) &&
        (!g('payee') || (!r.vendorId && r.payeeName === g('payee'))) &&
        (q.trade === undefined || r.trade === q.trade) &&
        (g('only') !== 'issue' || r.receiptIssue) &&
        (g('only') !== 'order' ||
          ['REQUESTED', 'ORDERED'].includes(r.status)) &&
        (g('only') !== 'auto' || r.auto),
    );
    const s = g('q').toLowerCase();
    if (s)
      rows = rows.filter((r) =>
        [
          r.trade,
          r.vendorName ?? r.payeeName,
          r.item,
          r.memo,
          r.project?.name ?? '사무실',
          r.cardAlias,
          r.method,
          ...r.lines.map((l) => l.name),
        ].some((x) => x?.toLowerCase().includes(s)),
      );
    const dir = g('sort') === 'old' ? 1 : -1;
    rows.sort(
      (a, b) =>
        dir *
        (a.date.localeCompare(b.date) ||
          a.createdAt.getTime() - b.createdAt.getTime()),
    );
    const opts = await this.store.opts();
    // 계좌이체 · 부가세 포함인데 세금계산서를 받았다고 표시하지 않은 것
    const miss = (r: Rec) =>
      r.method === '계좌이체' &&
      (r.vatType ?? '포함') === '포함' &&
      !r.invoiceOn;
    const missing = opts.invoice ? rows.filter(miss).length : 0;
    if (g('only') === 'invoice') rows = rows.filter(miss);
    const sum = (l: Rec[]) =>
      l.reduce((a, r) => a + (this.store.seeAmount(u, r) ? r.amount : 0), 0);
    const wait = rows.filter((r) => r.status !== 'PAID');
    const offset = Math.max(0, Number(g('offset')) || 0);
    const limit = Math.min(5000, Math.max(1, Number(g('limit')) || 50));
    const byKind: Record<string, number> = {};
    for (const k of KINDS) byKind[k] = sum(rows.filter((r) => r.kind === k));
    byKind['기타'] = sum(rows.filter((r) => !KINDS.includes(r.kind)));
    return {
      rows: await this.store.views(u, rows.slice(offset, offset + limit)),
      total: rows.length,
      offset,
      limit,
      sum: sum(rows),
      byKind,
      waitSum: sum(wait),
      waitCount: wait.length,
      autoCount: rows.filter((r) => r.auto).length,
      invoiceMissing: missing,
      issueCount: rows.filter((r) => r.receiptIssue).length,
      orderCount: rows.filter((r) =>
        ['REQUESTED', 'ORDERED'].includes(r.status),
      ).length,
    };
  }

  private async rec(u: AuthUser, w: Who, id: string) {
    const [r] = await this.store.load({ ids: [id] });
    if (!r || !this.store.visible(u, w, r))
      throw new NotFoundException('지출을 찾지 못했어요.');
    return r;
  }

  async get(u: AuthUser, id: string) {
    const w = await this.store.who(u);
    return (await this.store.views(u, [await this.rec(u, w, id)]))[0];
  }

  private async views(u: AuthUser, ids: string[]) {
    const rows = await this.store.load({ ids });
    const order = new Map(ids.map((id, i) => [id, i]));
    rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    return this.store.views(u, rows);
  }

  /* ───────── 적기 ───────── */

  async create(u: AuthUser, d: SpendSaveDto) {
    const w = await this.store.who(u);
    const id = await this.createOne(u, w, d);
    return (await this.views(u, [id]))[0];
  }

  /** 업체: 고른 업체가 있는지, 새로 등록하기로 했으면 만든다 */
  private async vendorFor(
    u: AuthUser,
    d: Pick<SpendSaveDto, 'vendorId' | 'payeeName' | 'registerAs' | 'trade'>,
  ) {
    if (d.vendorId) {
      const v = await this.prisma.vendor.findUnique({
        where: { id: d.vendorId },
        select: { id: true, name: true, trade: true },
      });
      if (!v) throw new NotFoundException('거래처를 찾지 못했어요.');
      return v;
    }
    const name = d.payeeName?.trim();
    if (!name || !d.registerAs) return null;
    const v = await this.prisma.vendor.create({
      data: { name, trade: d.trade?.trim() || FALLBACK_TRADE },
      select: { id: true, name: true, trade: true },
    });
    await this.prisma.vendorExtra.create({
      data: {
        vendorId: v.id,
        kind: d.registerAs,
        trades: v.trade ? [v.trade] : [],
      },
    });
    await this.audit.log({
      actor: u,
      action: 'vendor.create',
      target: 'Vendor',
      targetId: v.id,
      diff: { name, from: 'spend' },
    });
    return v;
  }

  private lines(ls: SpendSaveDto['lines']): Line[] | undefined {
    return ls?.map((l, i) => ({
      ref: `m:${i}`,
      name: l.name.trim(),
      spec: l.spec?.trim() || null,
      unit: l.unit || '개',
      qty: l.qty,
      cost: l.cost,
    }));
  }

  private workers(ws: SpendSaveDto['workers']) {
    return ws?.map((x) => ({
      name: x.name.trim(),
      accountEnc: x.account?.trim() ? encryptField(x.account.trim()) : null,
      days: x.days,
      rate: x.rate,
      meal: x.meal,
      fare: x.fare,
    }));
  }

  /** 한 줄 적기. 만든 id 를 돌려준다 */
  private async createOne(
    u: AuthUser,
    w: Who,
    d: SpendSaveDto,
    x: Extra = {},
  ): Promise<string> {
    const company = !!d.company || !d.projectId;
    if (company && !w.write)
      throw new ForbiddenException(
        '사무실 지출은 지출 관리 수정 권한이 있어야 적어요.',
      );
    if (d.paid && !u.canSeeCost)
      throw new ForbiddenException(
        '결제 확인은 원가 열람 권한이 있는 사람이 표시해요.',
      );
    if (d.isPrivate && !w.pnl)
      throw new ForbiddenException(
        '비공개 지출은 프로젝트 손익 권한이 있어야 정해요.',
      );
    if (!d.amount) throw new BadRequestException('금액을 넣어 주세요.');
    const projectId = company ? null : d.projectId!;
    if (projectId) await this.lib.project(projectId);
    const vendor = await this.vendorFor(u, d);
    const kind = d.kind?.trim() || '자재';
    const m = spendMoney(
      {
        amount: d.amount,
        kind,
        deduct: d.deduct,
        bear: d.bear,
        refund: d.refund,
      },
      x.gross ? 'edit' : 'create',
    );
    const noTrade = company || kind === '경비';
    const memory = await this.store.setting<
      Record<string, { trade: string; kind: string }>
    >(SK.memory, {});
    const payeeName = vendor ? null : d.payeeName?.trim() || null;
    const memKey = vendor?.id ?? payeeName ?? '';
    let trade = noTrade ? '' : d.trade?.trim() || '';
    const auto = !noTrade && !trade;
    if (auto) trade = memory[memKey]?.trade || vendor?.trade || FALLBACK_TRADE;
    const date = d.date?.slice(0, 10) ?? kstToday();
    const status = d.paid ? 'PAID' : 'RECEIVED';
    const method = d.method || null;
    const lines = this.lines(d.lines);
    const extras = {
      kind,
      payeeName,
      accountEnc: d.account?.trim() ? encryptField(d.account.trim()) : null,
      cardAlias: method === '카드' ? d.cardAlias || null : null,
      vatType: d.vatType || null,
      refund: !!d.refund,
      points: d.points ?? null,
      invoiceOn: !!d.invoiceOn,
      isPrivate: !!d.isPrivate,
      deduct: m.deduct,
      bear: !!m.deduct && !!d.bear,
      tax: m.tax,
      net: m.net,
      workers: json(this.workers(d.workers) ?? null),
      splitGroup: x.splitGroup ?? null,
      splitLabel: x.splitLabel ?? null,
      recurringId: x.recurringId ?? null,
      src: d.src ?? 'manual',
      auto,
    };
    const item =
      d.item?.trim() ||
      vendor?.name ||
      payeeName ||
      SPEND_KIND_LABEL[kind] ||
      kind;
    const payDue = x.payDue ?? d.payDue ?? null;
    let id: string;
    if (company) {
      const e = await this.prisma.spendEntry.create({
        data: {
          office: true,
          date: day(date),
          trade,
          vendorId: vendor?.id ?? null,
          item,
          amount: m.stored,
          status,
          paidAt: status === 'PAID' ? day(kstToday()) : null,
          payDue: payDue ? day(payDue) : null,
          usedOn: d.usedOn ? day(d.usedOn) : null,
          method,
          memo: d.memo?.trim() || null,
          requestedBy: u.id,
          lines: json(lines ?? null),
          ...extras,
        },
      });
      id = e.id;
    } else {
      id = await this.prisma.$transaction(async (tx) => {
        const e = await tx.expense.create({
          data: {
            projectId: projectId!,
            date: day(date),
            trade,
            vendorId: vendor?.id ?? null,
            item,
            amount: m.stored,
            status,
            paidAt: status === 'PAID' ? day(kstToday()) : null,
            needBy: d.usedOn ? day(d.usedOn) : null,
            payDue: payDue ? day(payDue) : null,
            method,
            memo: d.memo?.trim() || null,
            requestedBy: u.id,
            lines: lines ? json(lines) : undefined,
          },
        });
        await tx.spendEntry.create({ data: { id: e.id, ...extras } });
        return e.id;
      });
    }
    if (d.files?.length) await this.attach(u, id, company, d.files);
    if (d.remember && memKey && !noTrade)
      await this.store.put(u, SK.memory, {
        ...memory,
        [memKey]: { trade, kind },
      });
    await this.audit.log({
      actor: u,
      action: 'spend.create',
      target: company ? 'SpendEntry' : 'Expense',
      targetId: id,
      diff: { projectId, item, amount: m.stored, kind, status },
    });
    if (projectId) await this.budget.check(projectId);
    return id;
  }

  /** 첨부 붙이기: 이 사람이 올린 파일만. 현장 지출은 ExpenseFile, 사무실 지출은 SpendFile */
  private async attach(
    u: AuthUser,
    id: string,
    office: boolean,
    files: SpendFileDto[],
  ) {
    await this.lib.ownFiles(
      u,
      files.map((f) => f.fileId),
    );
    try {
      if (office)
        await this.prisma.spendFile.createMany({
          data: files.map((f) => ({
            entryId: id,
            fileId: f.fileId,
            kind: f.kind ?? '영수증',
          })),
        });
      else
        await this.prisma.expenseFile.createMany({
          data: files.map((f) => ({
            expenseId: id,
            fileId: f.fileId,
            kind: f.kind ?? '영수증',
          })),
        });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new BadRequestException('이미 다른 곳에 붙인 파일이에요.');
      throw e;
    }
  }

  /* ───────── 고치기 ───────── */

  private canTouch(u: AuthUser, w: Who, r: Rec) {
    if (!w.write && r.requestedBy !== u.id)
      throw new ForbiddenException('다른 사람이 적은 지출은 고칠 수 없어요.');
    if (r.status === 'PAID' && !u.canSeeCost)
      throw new ForbiddenException(
        '결제 확인된 지출은 원가 열람 권한이 있는 사람이 고쳐요.',
      );
  }

  async update(u: AuthUser, id: string, d: SpendSaveDto) {
    const w = await this.store.who(u);
    const r = await this.rec(u, w, id);
    this.canTouch(u, w, r);
    const wasPaid = r.status === 'PAID';
    if (d.paid !== undefined && d.paid !== wasPaid && !u.canSeeCost)
      throw new ForbiddenException(
        '결제 확인은 원가 열람 권한이 있는 사람이 표시해요.',
      );
    if (d.amount !== undefined && !this.store.seeAmount(u, r))
      throw new ForbiddenException(
        '다른 사람이 적은 지출의 금액은 고칠 수 없어요.',
      );
    if (d.isPrivate !== undefined && d.isPrivate !== r.isPrivate && !w.pnl)
      throw new ForbiddenException(
        '비공개 지출은 프로젝트 손익 권한이 있어야 정해요.',
      );
    const company =
      d.company !== undefined
        ? d.company || (d.projectId === null && !r.projectId)
        : d.projectId === null
          ? true
          : r.office;
    const projectId = company ? null : (d.projectId ?? r.projectId);
    if (!company && !projectId)
      throw new BadRequestException('현장을 골라 주세요.');
    if (company && !r.office) {
      if (!w.write)
        throw new ForbiddenException(
          '사무실 지출은 지출 관리 수정 권한이 있어야 적어요.',
        );
      if (r.lines.some((l) => !l.ref.startsWith('m:')) || r.receipt)
        throw new BadRequestException(
          '견적 발주에서 온 지출은 사무실로 옮길 수 없어요.',
        );
    }
    if (projectId && projectId !== r.projectId)
      await this.lib.project(projectId);

    const vendor =
      d.vendorId !== undefined || d.registerAs
        ? await this.vendorFor(u, {
            vendorId: d.vendorId,
            payeeName: d.payeeName ?? r.payeeName,
            registerAs: d.registerAs,
            trade: d.trade ?? r.trade,
          })
        : r.vendorId
          ? { id: r.vendorId, name: r.vendorName ?? '', trade: r.trade }
          : null;
    const payeeName = vendor
      ? null
      : d.payeeName !== undefined
        ? d.payeeName?.trim() || null
        : r.payeeName;
    const kind = d.kind?.trim() || r.kind;
    const refund = d.refund ?? r.refund;
    const deduct = d.deduct !== undefined ? d.deduct : r.deduct;
    const bear = d.bear ?? r.bear;
    const amount = d.amount ?? Math.abs(r.amount);
    const same =
      amount === Math.abs(r.amount) &&
      refund === r.refund &&
      deduct === r.deduct &&
      bear === r.bear &&
      kind === r.kind;
    const m = same
      ? {
          stored: r.amount,
          tax: r.tax ?? 0,
          net: r.net ?? Math.abs(r.amount),
          deduct: r.deduct,
        }
      : spendMoney({ amount, kind, deduct, bear, refund }, 'edit');
    const noTrade = company || kind === '경비';
    const tradeIn = d.trade?.trim();
    const trade = noTrade ? '' : tradeIn || r.trade || FALLBACK_TRADE;
    const auto = noTrade ? false : tradeIn ? false : r.auto;
    let status = r.status;
    let paidAt = r.paidAt;
    if (d.paid === true && !wasPaid) {
      status = 'PAID';
      paidAt = kstToday();
    } else if (d.paid === false && wasPaid) {
      status = 'RECEIVED';
      paidAt = null;
    }
    const method = d.method !== undefined ? d.method || null : r.method;
    const lines = this.lines(d.lines);
    const workers = this.workers(d.workers);
    const base = {
      date: day(d.date ?? r.date),
      trade,
      vendorId: vendor?.id ?? null,
      item: d.item?.trim() || r.item,
      amount: m.stored,
      status,
      paidAt: paidAt ? day(paidAt) : null,
      payDue:
        d.payDue !== undefined
          ? d.payDue
            ? day(d.payDue)
            : null
          : r.payDue
            ? day(r.payDue)
            : null,
      method,
      memo: d.memo !== undefined ? d.memo?.trim() || null : r.memo,
    };
    const usedOn =
      d.usedOn !== undefined
        ? d.usedOn
          ? day(d.usedOn)
          : null
        : r.usedOn
          ? day(r.usedOn)
          : null;
    const extras = {
      kind,
      payeeName,
      accountEnc:
        d.account !== undefined
          ? d.account?.trim()
            ? encryptField(d.account.trim())
            : null
          : r.accountEnc,
      cardAlias:
        method === '카드'
          ? d.cardAlias !== undefined
            ? d.cardAlias || null
            : r.cardAlias
          : null,
      vatType: d.vatType !== undefined ? d.vatType || null : r.vatType,
      refund,
      points: d.points !== undefined ? d.points : r.points,
      invoiceOn: d.invoiceOn ?? r.invoiceOn,
      isPrivate: d.isPrivate ?? r.isPrivate,
      deduct: m.deduct,
      bear: !!m.deduct && bear,
      tax: m.tax,
      net: m.net,
      workers: workers ? json(workers) : json(r.workers),
      auto,
    };
    const finalLines = lines ? json(lines) : undefined;

    await this.prisma.$transaction(async (tx) => {
      if (!company) {
        const exp = {
          ...base,
          status: base.status as Prisma.ExpenseCreateInput['status'],
          projectId: projectId!,
          needBy: usedOn,
          ...(finalLines !== undefined ? { lines: finalLines } : {}),
        };
        if (r.office) {
          // 사무실 → 현장: Expense 를 같은 id 로 만들고 첨부를 옮긴다
          await tx.expense.create({
            data: {
              id,
              ...exp,
              lines: finalLines ?? json(r.lines.length ? r.lines : null),
              evidence: r.evidence,
              requestedBy: r.requestedBy,
              createdAt: r.createdAt,
            },
          });
          const fs = await tx.spendFile.findMany({ where: { entryId: id } });
          await tx.spendFile.deleteMany({ where: { entryId: id } });
          if (fs.length)
            await tx.expenseFile.createMany({
              data: fs.map((f) => ({
                expenseId: id,
                fileId: f.fileId,
                kind: f.kind,
              })),
            });
          await tx.spendEntry.update({
            where: { id },
            data: {
              office: false,
              date: null,
              trade: null,
              vendorId: null,
              item: null,
              amount: null,
              status: null,
              paidAt: null,
              payDue: null,
              method: null,
              memo: null,
              evidence: null,
              requestedBy: null,
              lines: Prisma.DbNull,
              usedOn: null,
              ...extras,
            },
          });
        } else {
          await tx.expense.update({ where: { id }, data: exp });
          await tx.spendEntry.upsert({
            where: { id },
            create: { id, ...extras },
            update: extras,
          });
        }
      } else {
        const off = {
          office: true,
          ...base,
          usedOn,
          evidence: r.evidence,
          requestedBy: r.requestedBy,
          ...(finalLines !== undefined
            ? { lines: finalLines }
            : { lines: json(r.lines.length ? r.lines : null) }),
          ...extras,
        };
        if (!r.office) {
          // 현장 → 사무실: SpendEntry 에 본체를 옮기고 Expense 를 지운다(첨부는 SpendFile 로)
          const fs = await tx.expenseFile.findMany({
            where: { expenseId: id },
          });
          await tx.spendEntry.upsert({
            where: { id },
            create: { id, ...off, createdAt: r.createdAt },
            update: off,
          });
          await tx.expense.delete({ where: { id } });
          if (fs.length)
            await tx.spendFile.createMany({
              data: fs.map((f) => ({
                entryId: id,
                fileId: f.fileId,
                kind: f.kind,
              })),
            });
        } else await tx.spendEntry.update({ where: { id }, data: off });
      }
    });
    await this.audit.log({
      actor: u,
      action: 'spend.update',
      target: company ? 'SpendEntry' : 'Expense',
      targetId: id,
      diff: {
        projectId,
        amount: m.stored,
        status,
        kind,
        trade,
        item: base.item,
        account: d.account === undefined ? null : '(바뀜)',
        from: { projectId: r.projectId, amount: r.amount, status: r.status },
      },
    });
    for (const p of new Set([r.projectId, projectId]))
      if (p) await this.budget.check(p);
    return (await this.views(u, [id]))[0];
  }

  async remove(u: AuthUser, id: string) {
    const w = await this.store.who(u);
    const r = await this.rec(u, w, id);
    if (r.status === 'PAID' && !u.canSeeCost)
      throw new ForbiddenException(
        '결제 확인된 지출은 원가 열람 권한이 있는 사람이 지워요.',
      );
    if (!w.write && r.requestedBy !== u.id)
      throw new ForbiddenException('다른 사람이 적은 지출은 지울 수 없어요.');
    const fileIds = r.files.map((f) => f.fileId);
    await this.prisma.$transaction(async (tx) => {
      if (!r.office) await tx.expense.delete({ where: { id } });
      await tx.spendFile.deleteMany({ where: { entryId: id } });
      await tx.spendEntry.deleteMany({ where: { id } });
    });
    await this.files.remove(fileIds);
    await this.audit.log({
      actor: u,
      action: 'spend.delete',
      target: r.office ? 'SpendEntry' : 'Expense',
      targetId: id,
      diff: {
        projectId: r.projectId,
        item: r.item,
        amount: r.amount,
        status: r.status,
      },
    });
    if (r.projectId) await this.budget.check(r.projectId);
    return { ok: true };
  }

  /** 첨부 더하기 (현장 · 사무실 지출 모두. 기존 expenses/:id/files 는 현장 지출만 된다) */
  async addFiles(u: AuthUser, id: string, d: SpendFilesDto) {
    const w = await this.store.who(u);
    const r = await this.rec(u, w, id);
    if (!w.write && r.requestedBy !== u.id)
      throw new ForbiddenException('다른 사람이 적은 지출은 고칠 수 없어요.');
    if (d.files.length) await this.attach(u, id, r.office, d.files);
    return (await this.views(u, [id]))[0];
  }

  async removeFile(u: AuthUser, id: string, fid: string) {
    const w = await this.store.who(u);
    const r = await this.rec(u, w, id);
    if (!w.write && r.requestedBy !== u.id)
      throw new ForbiddenException('다른 사람이 적은 지출은 고칠 수 없어요.');
    const f = r.files.find((x) => x.id === fid);
    if (!f) throw new NotFoundException('첨부를 찾지 못했어요.');
    if (r.office) await this.prisma.spendFile.delete({ where: { id: fid } });
    await this.files.remove([f.fileId]);
    return (await this.views(u, [id]))[0];
  }

  /** 세금계산서 받음 켜고 끄기 */
  async invoice(u: AuthUser, id: string) {
    const w = await this.store.who(u);
    const r = await this.rec(u, w, id);
    if (!w.write && r.requestedBy !== u.id)
      throw new ForbiddenException('다른 사람이 적은 지출은 고칠 수 없어요.');
    await this.prisma.spendEntry.upsert({
      where: { id },
      create: { id, invoiceOn: !r.invoiceOn },
      update: { invoiceOn: !r.invoiceOn },
    });
    await this.audit.log({
      actor: u,
      action: 'spend.invoice',
      target: r.office ? 'SpendEntry' : 'Expense',
      targetId: id,
      diff: { invoiceOn: !r.invoiceOn },
    });
    return (await this.views(u, [id]))[0];
  }

  /** 지금 줄 → 저장할 모양 (회차 나누기에서 같은 내용으로 줄을 더 만들 때) */
  private toSave(r: Rec): SpendSaveDto {
    return {
      kind: r.kind,
      company: r.office,
      projectId: r.projectId,
      date: r.date,
      usedOn: r.usedOn,
      trade: r.trade,
      vendorId: r.vendorId,
      payeeName: r.payeeName,
      account: decryptField(r.accountEnc),
      item: r.item,
      amount: Math.abs(r.amount),
      method: r.method,
      cardAlias: r.cardAlias,
      vatType: r.vatType,
      memo: r.memo,
      refund: r.refund,
      invoiceOn: r.invoiceOn,
      isPrivate: r.isPrivate,
      paid: false,
      deduct: r.deduct,
      bear: r.bear,
      src: r.src ?? 'manual',
    };
  }

  /** 이미 적은 지출을 회차(선금 · 중도금 · 잔금)로 나누기. 첫 회차는 이 줄을 고치고 나머지는 새 줄 */
  async split(u: AuthUser, id: string, d: SpendSplitDto) {
    const w = await this.store.who(u);
    const r = await this.rec(u, w, id);
    this.canTouch(u, w, r);
    if (!this.store.seeAmount(u, r))
      throw new ForbiddenException(
        '다른 사람이 적은 지출의 금액은 고칠 수 없어요.',
      );
    const rounds = d.rounds.filter((x) => x.amount > 0);
    if (rounds.length < 2)
      throw new BadRequestException('회차는 둘 이상으로 나눠요.');
    const group = r.splitGroup ?? randomUUID();
    const [first, ...rest] = rounds;
    const m = spendMoney(
      {
        amount: first.amount,
        kind: r.kind,
        deduct: r.deduct,
        bear: r.bear,
        refund: r.refund,
      },
      'edit',
    );
    const base = {
      date: day(first.date),
      payDue: day(first.date),
      amount: m.stored,
      ...(first.memo ? { memo: first.memo } : {}),
    };
    const meta = {
      splitGroup: group,
      splitLabel: first.label,
      tax: m.tax,
      net: m.net,
    };
    if (r.office)
      await this.prisma.spendEntry.update({
        where: { id },
        data: { ...base, ...meta },
      });
    else
      await this.prisma.$transaction([
        this.prisma.expense.update({ where: { id }, data: base }),
        this.prisma.spendEntry.upsert({
          where: { id },
          create: { id, kind: r.kind, ...meta },
          update: meta,
        }),
      ]);
    const ids = [id];
    const save = this.toSave(r);
    for (const x of rest)
      ids.push(
        await this.createOne(
          u,
          w,
          { ...save, amount: x.amount, date: x.date, memo: x.memo ?? r.memo },
          {
            splitGroup: group,
            splitLabel: x.label,
            payDue: x.date,
            gross: true,
          },
        ),
      );
    await this.audit.log({
      actor: u,
      action: 'spend.split',
      target: r.office ? 'SpendEntry' : 'Expense',
      targetId: id,
      diff: { rounds: rounds.map((x) => [x.label, x.amount]), ids },
    });
    if (r.projectId) await this.budget.check(r.projectId);
    return this.views(u, ids);
  }

  /** 나눠서 등록: 여러 현장 줄 또는 회차 */
  async bulk(u: AuthUser, d: SpendBulkDto) {
    const w = await this.store.who(u);
    const ids: string[] = [];
    if (d.rows?.length) {
      for (const x of d.rows)
        ids.push(
          await this.createOne(u, w, {
            ...d.common,
            projectId: x.company ? null : (x.projectId ?? null),
            company: !!x.company || !x.projectId,
            trade: x.trade ?? d.common.trade,
            amount: x.amount,
            item: x.item ?? d.common.item,
            isPrivate: x.isPrivate ?? d.common.isPrivate,
            files: undefined,
          }),
        );
    } else if (d.rounds?.length) {
      if (d.rounds.length < 2)
        throw new BadRequestException('회차는 둘 이상으로 나눠요.');
      const group = randomUUID();
      for (const x of d.rounds)
        ids.push(
          await this.createOne(
            u,
            w,
            {
              ...d.common,
              amount: x.amount,
              date: x.date,
              memo: x.memo ?? d.common.memo,
              files: undefined,
            },
            { splitGroup: group, splitLabel: x.label, payDue: x.date },
          ),
        );
    } else throw new BadRequestException('나눠서 적을 줄이 없어요.');
    return this.views(u, ids);
  }

  /** 결제 대기 ↔ 확인 (여러 건) */
  async paid(u: AuthUser, d: SpendPaidDto) {
    const w = await this.store.who(u);
    if (!u.canSeeCost || !w.write)
      throw new ForbiddenException(
        '결제 확인은 원가 열람 권한과 지출 관리 수정 권한이 있어야 표시해요.',
      );
    const ids = [...new Set(d.ids)];
    const rows = (await this.store.load({ ids })).filter((r) =>
      this.store.visible(u, w, r),
    );
    const change = rows.filter((r) => (r.status === 'PAID') !== d.paid);
    const data = d.paid
      ? { status: 'PAID' as const, paidAt: day(kstToday()) }
      : { status: 'RECEIVED' as const, paidAt: null };
    const proj = change.filter((r) => !r.office).map((r) => r.id);
    const off = change.filter((r) => r.office).map((r) => r.id);
    await this.prisma.$transaction([
      this.prisma.expense.updateMany({ where: { id: { in: proj } }, data }),
      this.prisma.spendEntry.updateMany({
        where: { id: { in: off }, office: true },
        data,
      }),
    ]);
    if (change.length)
      await this.audit.log({
        actor: u,
        action: d.paid ? 'spend.paid' : 'spend.unpaid',
        target: 'Expense',
        targetId: change[0].id,
        diff: { ids: change.map((r) => r.id) },
      });
    return this.views(
      u,
      rows.map((r) => r.id),
    );
  }

  /* ───────── 거들기 ───────── */

  /** 현장 출근부(출역)에서 작업자별로 모은다. 일당 · 계좌는 원가 열람 권한이 있어야 보인다 */
  async attendance(u: AuthUser, q: Record<string, string | undefined>) {
    const projectId = q.projectId ?? '';
    await this.lib.project(projectId);
    const days = await this.prisma.payDay.findMany({
      where: {
        projectId,
        date: {
          ...(q.from ? { gte: day(q.from) } : {}),
          ...(q.to ? { lte: day(q.to) } : {}),
        },
      },
      orderBy: { date: 'asc' },
      include: {
        worker: {
          select: {
            name: true,
            trade: true,
            bankAccountEnc: true,
            taxMode: true,
          },
        },
      },
    });
    const by = new Map<
      string,
      {
        name: string;
        trade: string | null;
        account: string | null;
        taxMode: string;
        days: number;
        pay: number;
        rate: number;
        from: string;
        to: string;
      }
    >();
    for (const x of days) {
      const d = iso(x.date);
      const cur = by.get(x.workerId) ?? {
        name: x.worker.name,
        trade: x.worker.trade,
        account: u.canSeeCost ? decryptField(x.worker.bankAccountEnc) : null,
        taxMode: x.worker.taxMode,
        days: 0,
        pay: 0,
        rate: 0,
        from: d,
        to: d,
      };
      cur.days += x.units;
      cur.pay += u.canSeeCost ? Math.round(x.units * x.rate) : 0;
      cur.rate = u.canSeeCost ? x.rate : 0;
      cur.to = d;
      by.set(x.workerId, cur);
    }
    return [...by.values()];
  }

  /** 지출 화면에서 현장을 바로 만든다 (프로젝트 빠른 만들기와 같다) */
  async project(u: AuthUser, d: SpendProjectDto) {
    const w = await this.store.who(u);
    if (!w.full && u.access.proj !== 'WRITE')
      throw new ForbiddenException('현장을 만들 권한이 없어요.');
    const made = (await this.projx.quick(u, {
      name: d.name,
      customerName: d.customerName,
    })) as { id: string };
    const p = await this.prisma.project.findUniqueOrThrow({
      where: { id: made.id },
      select: { id: true, name: true, status: true, colorKey: true },
    });
    return { ...p, trades: [] as string[] };
  }

  /** 영수증 읽기: 아직 연결 전이라 미리 정해 둔 예시 값을 준다(화면이 예시라고 알린다) */
  receipt(d: SpendReceiptDto) {
    return {
      example: true,
      source: d.name ?? '영수증',
      date: kstToday(),
      amount: 55000,
      payee: '예시 자재상',
      account: '',
      kind: '자재',
      trade: '',
      item: '(예시) 실리콘 · 마스킹테이프',
      vatType: '포함',
      method: '카드',
      lines: [
        { name: '(예시) 실리콘', qty: 10, unit: '개', cost: 4000 },
        { name: '(예시) 마스킹테이프', qty: 5, unit: '개', cost: 3000 },
      ],
    };
  }

  /* ───────── 설정 ───────── */

  private needWrite(w: Who) {
    if (!w.write)
      throw new ForbiddenException('지출 관리 수정 권한이 있어야 바꿔요.');
  }

  async setTrades(u: AuthUser, d: SpendTradesDto) {
    this.needWrite(await this.store.who(u));
    const base = BOARD_TRADES.map((t) => t.name);
    const list = [
      ...new Set(d.trades.map((t) => t.trim()).filter((t) => t)),
    ].filter((t) => !base.includes(t));
    await this.store.put(u, SK.trades, list);
    return list;
  }

  async cards() {
    const list = await this.store.setting<SpendCard[]>(SK.cards, []);
    const counts = await this.prisma.spendEntry.groupBy({
      by: ['cardAlias'],
      where: { cardAlias: { not: null } },
      _count: { _all: true },
    });
    const c = new Map(counts.map((x) => [x.cardAlias, x._count._all]));
    return list.map((x) => ({ ...x, count: c.get(x.label) ?? 0 }));
  }

  async setCards(u: AuthUser, d: SpendCardsDto) {
    this.needWrite(await this.store.who(u));
    const labels = d.cards.map((c) => c.label.trim());
    if (labels.some((l) => !l))
      throw new BadRequestException('별명이 빈 카드가 있어요.');
    if (new Set(labels).size !== labels.length)
      throw new BadRequestException('같은 별명이 있어요.');
    const list: SpendCard[] = d.cards.map((c) => ({
      id: c.id ?? randomUUID(),
      label: c.label.trim(),
      active: c.active,
      isDefault: false,
    }));
    // 기본 카드는 쓰는 카드 중 하나만
    const def =
      d.cards.findIndex((c, i) => c.isDefault && list[i].active) >= 0
        ? d.cards.findIndex((c, i) => c.isDefault && list[i].active)
        : list.findIndex((c) => c.active);
    if (def >= 0) list[def].isDefault = true;
    await this.store.put(u, SK.cards, list);
    await this.audit.log({
      actor: u,
      action: 'spend.cards',
      target: 'Setting',
      targetId: SK.cards,
      diff: { labels },
    });
    return this.cards();
  }

  async setOpts(u: AuthUser, d: SpendOptsDto) {
    this.needWrite(await this.store.who(u));
    const cur = await this.store.opts();
    const next = {
      paySchedule: d.paySchedule ?? cur.paySchedule,
      invoice: d.invoice ?? cur.invoice,
    };
    await this.store.put(u, SK.opts, next);
    return next;
  }

  /* ───────── 반복 지출 ───────── */

  private async recurringList() {
    const rs = await this.prisma.spendRecurring.findMany({
      orderBy: [{ active: 'desc' }, { nextOn: 'asc' }],
    });
    const vIds = rs.map((r) => r.vendorId).filter((x): x is string => !!x);
    const vs = vIds.length
      ? await this.prisma.vendor.findMany({
          where: { id: { in: vIds } },
          select: { id: true, name: true },
        })
      : [];
    const vn = new Map(vs.map((v) => [v.id, v.name]));
    return rs.map((r) => ({
      id: r.id,
      every: r.every,
      months: r.months,
      day: r.day,
      nextOn: iso(r.nextOn),
      endOn: r.endOn ? iso(r.endOn) : null,
      active: r.active,
      item: r.item,
      amount: r.amount,
      method: r.method,
      vendorId: r.vendorId,
      cardAlias: r.cardAlias,
      payeeName: r.payeeName,
      payee: (r.vendorId ? vn.get(r.vendorId) : null) ?? r.payeeName ?? '',
    }));
  }

  async recurring(u: AuthUser) {
    await this.store.who(u);
    await this.catchUp();
    return this.recurringList();
  }

  /** 날이 된 반복 지출을 사무실 경비 · 결제 대기로 만든다. 목록 · 처음 불러오기 때 한 번씩 돈다 */
  async catchUp(only?: string) {
    const today = kstToday();
    const due = await this.prisma.spendRecurring.findMany({
      where: {
        active: true,
        nextOn: { lte: day(today) },
        ...(only ? { id: only } : {}),
      },
    });
    let made = 0;
    for (const r of due) {
      const plan = recurringDue(
        iso(r.nextOn),
        r.every,
        r.months,
        r.day,
        today,
        r.endOn ? iso(r.endOn) : null,
      );
      // 다른 요청이 먼저 만들었으면 건너뛴다 (nextOn 이 바뀌었으면 0건)
      const moved = await this.prisma.spendRecurring.updateMany({
        where: { id: r.id, nextOn: r.nextOn },
        data: plan.next
          ? { nextOn: day(plan.next) }
          : { active: false, nextOn: day(plan.due.at(-1) ?? iso(r.nextOn)) },
      });
      if (!moved.count) continue;
      if (plan.due.length)
        await this.prisma.spendEntry.createMany({
          data: plan.due.map((d) => ({
            office: true,
            date: day(d),
            trade: '',
            vendorId: r.vendorId,
            item: r.item,
            amount: r.amount,
            status: 'RECEIVED',
            method: r.method,
            cardAlias: r.method === '카드' ? r.cardAlias : null,
            payeeName: r.vendorId ? null : r.payeeName,
            requestedBy: r.by,
            kind: '경비',
            recurringId: r.id,
            src: 'recurring',
          })),
        });
      made += plan.due.length;
    }
    return made;
  }

  private async saveRecurring(
    u: AuthUser,
    id: string | null,
    d: SpendRecurringDto,
  ) {
    this.needWrite(await this.store.who(u));
    if (d.vendorId) {
      const v = await this.prisma.vendor.findUnique({
        where: { id: d.vendorId },
        select: { id: true },
      });
      if (!v) throw new NotFoundException('거래처를 찾지 못했어요.');
    }
    const start = d.startOn.slice(0, 10);
    const data = {
      every: d.every,
      months: d.every === 'N_MONTHS' ? (d.months ?? 2) : 1,
      day: Number(start.slice(8, 10)),
      nextOn: day(start),
      endOn: d.endOn ? day(d.endOn) : null,
      active: d.active ?? true,
      item: d.item.trim(),
      amount: d.amount,
      method: d.method || null,
      cardAlias: d.method === '카드' ? d.cardAlias || null : null,
      vendorId: d.vendorId || null,
      payeeName: d.vendorId ? null : d.payeeName?.trim() || null,
    };
    let rid = id;
    if (rid) {
      const cur = await this.prisma.spendRecurring.findUnique({
        where: { id: rid },
      });
      if (!cur) throw new NotFoundException('반복 지출을 찾지 못했어요.');
      await this.prisma.spendRecurring.update({ where: { id: rid }, data });
    } else
      rid = (
        await this.prisma.spendRecurring.create({ data: { ...data, by: u.id } })
      ).id;
    await this.audit.log({
      actor: u,
      action: id ? 'spend.recurring.update' : 'spend.recurring.create',
      target: 'SpendRecurring',
      targetId: rid,
      diff: { ...data },
    });
    const made = data.active ? await this.catchUp(rid) : 0;
    return { list: await this.recurringList(), made };
  }

  addRecurring(u: AuthUser, d: SpendRecurringDto) {
    return this.saveRecurring(u, null, d);
  }

  patchRecurring(u: AuthUser, id: string, d: SpendRecurringDto) {
    return this.saveRecurring(u, id, d);
  }

  async removeRecurring(u: AuthUser, id: string) {
    this.needWrite(await this.store.who(u));
    const n = await this.prisma.spendRecurring.deleteMany({ where: { id } });
    if (!n.count) throw new NotFoundException('반복 지출을 찾지 못했어요.');
    await this.audit.log({
      actor: u,
      action: 'spend.recurring.delete',
      target: 'SpendRecurring',
      targetId: id,
    });
    return { list: await this.recurringList() };
  }

  /* ───────── 엑셀로 한 번에 ───────── */

  async import(u: AuthUser, d: SpendImportDto) {
    const w = await this.store.who(u);
    if (!d.rows.length) return d.check ? { duplicates: [] } : { created: 0 };
    const dates = d.rows.map((r) => r.date?.slice(0, 10) ?? kstToday()).sort();
    const have = await this.store.load({
      from: dates[0],
      to: dates[dates.length - 1],
    });
    // 같은 날 · 같은 금액 · 같은 현장(또는 사무실)에 거래처나 내역까지 같으면 겹친다고 본다
    const dup = (x: SpendSaveDto) =>
      have.some(
        (r) =>
          r.date === (x.date?.slice(0, 10) ?? kstToday()) &&
          Math.abs(r.amount) === x.amount &&
          (x.company || !x.projectId
            ? r.office
            : r.projectId === x.projectId) &&
          ((!!x.vendorId && r.vendorId === x.vendorId) ||
            (!!x.payeeName && r.payeeName === x.payeeName) ||
            r.item === x.item?.trim()),
      );
    const duplicates = d.rows.flatMap((x, i) => (dup(x) ? [i] : []));
    if (d.check) return { duplicates };
    let created = 0;
    for (const [i, x] of d.rows.entries()) {
      if (!d.keepDup && duplicates.includes(i)) continue;
      await this.createOne(
        u,
        w,
        { ...x, src: 'excel', files: undefined },
        { gross: true },
      );
      created++;
    }
    return { created };
  }

  /* ───────── 자재 가격 추적 ───────── */

  async prices(u: AuthUser) {
    if (!u.canSeeCost)
      throw new ForbiddenException('자재 가격은 원가 열람 권한이 있어야 봐요.');
    const alias = await this.store.setting<Record<string, string>>(
      SK.priceAlias,
      {},
    );
    const rows = await this.store.load();
    type Pt = { date: string; cost: number; qty: number; vendor: string };
    const by = new Map<string, { unit: string; pts: Pt[] }>();
    for (const r of rows)
      for (const l of r.lines) {
        if (!l.name.trim() || !l.cost || l.cost <= 0) continue;
        const name = alias[l.name.trim()] ?? l.name.trim();
        // 견적 발주 줄의 원가는 부가세 별도라 1.1 을 곱해 맞춘다
        const cost = l.ref.startsWith('m:') ? l.cost : Math.round(l.cost * 1.1);
        const g = by.get(name) ?? { unit: l.unit, pts: [] };
        g.pts.push({
          date: r.date,
          cost,
          qty: l.qty,
          vendor: r.vendorName ?? r.payeeName ?? '거래처 없음',
        });
        by.set(name, g);
      }
    const avg = (l: number[]) =>
      Math.round(l.reduce((a, b) => a + b, 0) / l.length);
    const items = [...by.entries()].map(([name, g]) => {
      const pts = g.pts.sort((a, b) => a.date.localeCompare(b.date));
      const costs = pts.map((p) => p.cost);
      const vs = new Map<string, Pt[]>();
      for (const p of pts) vs.set(p.vendor, [...(vs.get(p.vendor) ?? []), p]);
      return {
        name,
        unit: g.unit,
        count: pts.length,
        avg: avg(costs),
        min: Math.min(...costs),
        max: Math.max(...costs),
        last: pts[pts.length - 1],
        vendors: [...vs.entries()]
          .map(([vendor, l]) => ({
            vendor,
            last: l[l.length - 1].cost,
            lastDate: l[l.length - 1].date,
            avg: avg(l.map((p) => p.cost)),
            min: Math.min(...l.map((p) => p.cost)),
            count: l.length,
          }))
          .sort((a, b) => a.avg - b.avg),
        trend: pts.slice(-50),
      };
    });
    items.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { alias, items };
  }

  async setAlias(u: AuthUser, d: SpendAliasDto) {
    const w = await this.store.who(u);
    this.needWrite(w);
    const from = d.from.trim();
    const to = d.to.trim();
    if (from === to)
      throw new BadRequestException('같은 이름으로는 합칠 수 없어요.');
    const alias = await this.store.setting<Record<string, string>>(
      SK.priceAlias,
      {},
    );
    const target = alias[to] ?? to;
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(alias))
      next[k] = v === from ? target : v;
    next[from] = target;
    delete next[target];
    await this.store.put(u, SK.priceAlias, next);
    return this.prices(u);
  }

  /* ───────── 사무실 달력: 돈 나갈 날 ───────── */

  async due(u: AuthUser, q: Record<string, string | undefined>) {
    const opts = await this.store.opts();
    if (!opts.paySchedule) return [];
    const w = await this.store.who(u);
    const rows = await this.store.load();
    return rows
      .filter(
        (r) =>
          r.status !== 'PAID' &&
          inRange(r.payDue, q.from, q.to) &&
          this.store.visible(u, w, r) &&
          this.store.seeAmount(u, r),
      )
      .sort((a, b) => (a.payDue ?? '').localeCompare(b.payDue ?? ''))
      .map((r) => ({
        id: r.id,
        due: r.payDue!,
        title: r.vendorName ?? r.payeeName ?? r.item,
        item: r.item,
        amount: Math.abs(r.amount),
        project: r.project?.name ?? '사무실',
      }));
  }
}
