import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Expense, ExpenseStatus, Prisma } from '@prisma/client';
import {
  BOARD_COLORS_DEFAULT,
  mergeTrades,
  ORDER_COPY_DEFAULT,
  PAY_COPY_DEFAULT,
  type BoardColors,
  type BoardTrade,
  type OrderCopyConfig,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { FilesService } from '../../files/files.service';
import { PrismaService } from '../../prisma/prisma.service';
import { HomeAssetService } from '../home/home-asset.service';
import type { HomeWarehouseDto } from '../home/home.dto';
import { day, iso, kstToday, WorkLib } from '../work-lib';
import {
  coreDiff,
  finishCore,
  finishTrade,
  isLocked,
  isRound,
  readLines,
  roundStatus,
  roundTitle,
  sameCore,
  type DealLine,
  type LineCore,
} from './deal-lines';
import { DealStore, DEAL_KEY } from './deal-store';
import type {
  CopyConfigDto,
  LinePatchDto,
  OrderItemDto,
  OrderLinesDto,
  RoundPatchDto,
} from './deal.dto';

type Round = Pick<
  Expense,
  | 'id'
  | 'trade'
  | 'item'
  | 'vendorId'
  | 'needBy'
  | 'status'
  | 'amount'
  | 'lines'
  | 'createdAt'
>;

/**
 * 프로젝트 > 거래 > 발주 (메뉴 proj). 차수 하나 = 지출(Expense) 한 건, 품목 줄은 Expense.lines.
 * 마감재에서 확정한 것은 대기 줄로 들어오고(ref 'finish:<id>'), 원본이 바뀌면 줄에 알려 준다.
 * 금액은 원가라 원가 열람 권한이 없으면 null 로 준다.
 */
@Injectable()
export class DealOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly store: DealStore,
    private readonly lib: WorkLib,
    private readonly home: HomeAssetService,
  ) {}

  /* ───────── 읽기 ───────── */

  private async rounds(projectId: string): Promise<Round[]> {
    const rows = await this.prisma.expense.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'asc' }],
      select: {
        id: true,
        trade: true,
        item: true,
        vendorId: true,
        needBy: true,
        status: true,
        amount: true,
        lines: true,
        createdAt: true,
      },
    });
    return rows.filter(isRound);
  }

  /** 마감재의 지금 값 (브랜드는 덧붙인 값 → 라이브러리 값) */
  private async finishNow(projectId: string) {
    const [fs, xs] = await Promise.all([
      this.prisma.finishSelection.findMany({
        where: { projectId },
        include: {
          material: {
            select: {
              brand: true,
              photo: { select: { id: true, key: true } },
            },
          },
        },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.dealFinishExtra.findMany({ where: { projectId } }),
    ]);
    const ex = new Map(xs.map((x) => [x.finishId, x]));
    return fs.map((f) => {
      const x = ex.get(f.id);
      return {
        f,
        x,
        core: finishCore({
          name: f.name,
          spec: f.spec,
          unit: f.unit,
          qty: f.qty,
          brand: x?.brand || f.material?.brand || null,
        }),
      };
    });
  }

  /** 마감재 id → 들어가 있는 발주 자리 (마감재 탭의 order 칸 · '발주 목록에 없는' 수) */
  async finishIndex(projectId: string) {
    const rs = await this.rounds(projectId);
    const m = new Map<
      string,
      { expenseId: string; status: ExpenseStatus; state: 'WAIT' | 'DONE' }
    >();
    for (const r of rs)
      for (const l of readLines(r))
        if (l.finishId)
          m.set(l.finishId, {
            expenseId: r.id,
            status: r.status,
            state: l.state,
          });
    return m;
  }

  /** 확정했지만 발주 목록에 없는 마감재 */
  async unorderedFinishes(projectId: string) {
    const [idx, fs] = await Promise.all([
      this.finishIndex(projectId),
      this.prisma.finishSelection.findMany({
        where: { projectId, status: { not: 'CANDIDATE' }, expenseId: null },
        select: { id: true },
      }),
    ]);
    return fs.filter((f) => !idx.has(f.id)).map((f) => f.id);
  }

  async list(u: AuthUser, projectId: string) {
    await this.lib.project(projectId);
    const [rs, now, sort, unordered] = await Promise.all([
      this.rounds(projectId),
      this.finishNow(projectId),
      this.store.tradeSort(projectId),
      this.unorderedFinishes(projectId),
    ]);
    const vendors = await this.prisma.vendor.findMany({
      where: {
        id: { in: rs.flatMap((r) => (r.vendorId ? [r.vendorId] : [])) },
      },
      select: { id: true, name: true },
    });
    const vname = new Map(vendors.map((v) => [v.id, v.name]));
    const byFinish = new Map(now.map((n) => [n.f.id, n]));
    const photoOf = new Map<string, { id: string; key: string }>();
    const ownIds = now.flatMap((n) => (n.x?.photoId ? [n.x.photoId] : []));
    const owns = ownIds.length
      ? await this.prisma.fileObject.findMany({
          where: { id: { in: ownIds } },
          select: { id: true, key: true },
        })
      : [];
    const ownMap = new Map(owns.map((o) => [o.id, o]));
    for (const n of now) {
      const p =
        (n.x?.photoId && ownMap.get(n.x.photoId)) || n.f.material?.photo;
      if (p) photoOf.set(n.f.id, p);
    }
    const urls = await this.files.urls([...photoOf.values()]);
    const seq = new Map<string, number>();
    return {
      rounds: rs.map((r) => {
        const round = (seq.get(r.trade) ?? 0) + 1;
        seq.set(r.trade, round);
        return {
          id: r.id,
          trade: r.trade,
          round,
          item: r.item,
          vendorId: r.vendorId,
          vendor: r.vendorId ? (vname.get(r.vendorId) ?? null) : null,
          needBy: r.needBy ? iso(r.needBy) : null,
          status: r.status,
          amount: u.canSeeCost ? r.amount : null,
          locked: isLocked(r.status),
          lines: readLines(r).map((l) => {
            const n = l.finishId ? byFinish.get(l.finishId) : undefined;
            const snap = l.snap ?? lineCore(l);
            const changed = !!n && !sameCore(snap, n.core);
            const p = n ? photoOf.get(n.f.id) : undefined;
            return {
              ref: l.ref,
              name: l.name,
              brand: l.brand,
              spec: l.spec,
              unit: l.unit,
              qty: l.qty,
              note: l.note,
              state: l.state,
              sub: l.sub,
              from: n
                ? {
                    id: n.f.id,
                    space: n.f.space,
                    photoUrl: p ? (urls[p.id] ?? null) : null,
                    changed,
                    now: changed ? coreDiff(snap, n.core) : null,
                  }
                : null,
            };
          }),
        };
      }),
      tradeSort: sort,
      unordered: unordered.length,
    };
  }

  /* ───────── 쓰기 ───────── */

  private async round(projectId: string, id: string) {
    const r = await this.prisma.expense.findFirst({
      where: { id, projectId },
    });
    if (!r || !isRound(r))
      throw new NotFoundException('발주 차수를 찾지 못했어요.');
    return r;
  }

  /** 줄을 저장하고 차수 상태 · 이름 · 마감재 상태를 맞춘다 */
  private async writeLines(
    r: Pick<Expense, 'id' | 'trade' | 'status'>,
    lines: DealLine[],
  ) {
    const status = roundStatus(r.status, lines);
    await this.prisma.expense.update({
      where: { id: r.id },
      data: {
        lines: lines as unknown as Prisma.InputJsonValue,
        item: roundTitle(r.trade, lines),
        status,
      },
    });
    // 마감재 줄: 발주완료면 마감재도 발주완료, 대기로 돌리면 확정으로
    const done = lines.filter((l) => l.finishId && l.state === 'DONE');
    const wait = lines.filter((l) => l.finishId && l.state === 'WAIT');
    if (done.length)
      await this.prisma.finishSelection.updateMany({
        where: {
          id: { in: done.map((l) => l.finishId!) },
          status: { not: 'ORDERED' },
        },
        data: { status: 'ORDERED' },
      });
    if (wait.length)
      await this.prisma.finishSelection.updateMany({
        where: {
          id: { in: wait.map((l) => l.finishId!) },
          status: 'ORDERED',
          expenseId: null,
        },
        data: { status: 'CONFIRMED' },
      });
  }

  /** 그 공정에 줄을 넣을 차수: 마지막 '발주 요청' 차수, 없거나 fresh 면 새로 */
  private async target(
    u: AuthUser,
    projectId: string,
    trade: string,
    fresh: boolean,
  ) {
    if (!fresh) {
      const rs = (await this.rounds(projectId)).filter(
        (r) => r.trade === trade && r.status === 'REQUESTED',
      );
      const last = rs[rs.length - 1];
      if (last) return last;
    }
    return this.prisma.expense.create({
      data: {
        projectId,
        date: day(kstToday()),
        trade,
        item: `${trade} 발주`,
        amount: 0,
        status: 'REQUESTED',
        lines: [],
        memo: '발주 탭에서 만든 차수',
        requestedBy: u.id,
      },
    });
  }

  async addLines(u: AuthUser, projectId: string, d: OrderLinesDto) {
    await this.lib.project(projectId);
    if (!d.lines.length) throw new BadRequestException('넣을 품목이 없어요.');
    const r = await this.target(u, projectId, d.trade.trim(), !!d.fresh);
    const now = readLines({ ...r, lines: r.lines ?? [] });
    const base = Array.isArray(r.lines) && r.lines.length ? now : [];
    const stamp = Date.now().toString(36);
    const added = d.lines.map((l, i) => newLine(l, `new:${stamp}:${i}`));
    await this.writeLines(r, [...base, ...added]);
    await this.audit.log({
      actor: u,
      action: 'deal.order.lines',
      target: 'Expense',
      targetId: r.id,
      diff: { projectId, trade: d.trade, count: added.length },
    });
    return this.list(u, projectId);
  }

  /** 확정한 마감재 중 발주 목록에 없는 것을 공정별 대기 줄로 넣는다 */
  async collect(u: AuthUser, projectId: string, only?: string[]) {
    await this.lib.project(projectId);
    let ids = await this.unorderedFinishes(projectId);
    if (only) ids = ids.filter((i) => only.includes(i));
    if (!ids.length) return { added: 0 };
    const now = (await this.finishNow(projectId)).filter((n) =>
      ids.includes(n.f.id),
    );
    const byTrade = new Map<string, typeof now>();
    for (const n of now) {
      const t = finishTrade(n.f.category);
      byTrade.set(t, [...(byTrade.get(t) ?? []), n]);
    }
    for (const [trade, ns] of byTrade) {
      const r = await this.target(u, projectId, trade, false);
      const base = Array.isArray(r.lines) && r.lines.length ? readLines(r) : [];
      const add: DealLine[] = ns.map((n) => ({
        ref: `finish:${n.f.id}`,
        ...n.core,
        note: [n.f.space, n.f.note].filter(Boolean).join(' · ').slice(0, 200),
        state: 'WAIT',
        sub: false,
        cost: 0,
        finishId: n.f.id,
        snap: n.core,
      }));
      await this.writeLines(r, [...base, ...add]);
    }
    await this.audit.log({
      actor: u,
      action: 'deal.order.collect',
      target: 'Project',
      targetId: projectId,
      diff: { finishIds: ids },
    });
    return { added: now.length };
  }

  async patchRound(
    u: AuthUser,
    projectId: string,
    id: string,
    d: RoundPatchDto,
  ) {
    const r = await this.round(projectId, id);
    if (d.vendorId) {
      const v = await this.prisma.vendor.findUnique({
        where: { id: d.vendorId },
        select: { id: true },
      });
      if (!v) throw new NotFoundException('거래처를 찾지 못했어요.');
    }
    if (d.amount !== undefined && !u.canSeeCost)
      throw new BadRequestException(
        '금액은 원가 열람 권한이 있어야 고칠 수 있어요.',
      );
    await this.prisma.expense.update({
      where: { id },
      data: {
        vendorId: d.vendorId === undefined ? undefined : d.vendorId,
        needBy:
          d.needBy === undefined ? undefined : d.needBy ? day(d.needBy) : null,
        amount: d.amount,
      },
    });
    if (d.state) {
      if (isLocked(r.status))
        throw new BadRequestException(
          '입고 · 결제가 끝난 차수는 고칠 수 없어요.',
        );
      await this.writeLines(
        r,
        readLines(r).map((l) => ({ ...l, state: d.state! })),
      );
    }
    await this.audit.log({
      actor: u,
      action: 'deal.order.round',
      target: 'Expense',
      targetId: id,
      diff: { projectId, ...d },
    });
    return this.list(u, projectId);
  }

  async patchLine(u: AuthUser, projectId: string, id: string, d: LinePatchDto) {
    const r = await this.round(projectId, id);
    if (isLocked(r.status))
      throw new BadRequestException(
        '입고 · 결제가 끝난 차수는 고칠 수 없어요.',
      );
    const lines = readLines(r);
    const i = lines.findIndex((l) => l.ref === d.ref);
    if (i < 0) throw new NotFoundException('품목 줄을 찾지 못했어요.');
    const l = { ...lines[i] };
    if (d.op === 'remove') lines.splice(i, 1);
    else if (d.op === 'patch') {
      for (const k of ['name', 'brand', 'spec', 'unit', 'note'] as const)
        if (d[k] !== undefined) l[k] = d[k].trim();
      if (d.qty !== undefined) {
        if (d.qty <= 0)
          throw new BadRequestException('수량은 0보다 커야 해요.');
        l.qty = d.qty;
      }
      if (d.state) l.state = d.state;
      if (!l.snap && l.finishId) l.snap = lineCore(lines[i]);
      lines[i] = l;
    } else {
      // sync: 원본 값으로 맞춘다 · ack: 줄은 두고 알림만 끈다
      const n = l.finishId
        ? (await this.finishNow(projectId)).find((x) => x.f.id === l.finishId)
        : undefined;
      if (!n)
        throw new BadRequestException(
          '원본 마감재를 찾지 못했어요. 이미 지워졌을 수 있어요.',
        );
      if (d.op === 'sync') Object.assign(l, n.core);
      l.snap = n.core;
      lines[i] = l;
    }
    if (!lines.length && r.status === 'REQUESTED') {
      await this.prisma.expense.update({
        where: { id },
        data: { lines: [], item: `${r.trade} 발주` },
      });
    } else await this.writeLines(r, lines);
    if (d.op === 'remove' && l.finishId && l.state === 'DONE')
      await this.prisma.finishSelection.updateMany({
        where: { id: l.finishId, status: 'ORDERED', expenseId: null },
        data: { status: 'CONFIRMED' },
      });
    await this.audit.log({
      actor: u,
      action: 'deal.order.line',
      target: 'Expense',
      targetId: id,
      diff: { projectId, ...d },
    });
    return this.list(u, projectId);
  }

  /** 공정 비우기: 대기 줄을 지우고, 비고 남은 줄이 없는 발주 요청 차수(금액 0)는 지운다 */
  async clearTrade(u: AuthUser, projectId: string, trade: string) {
    await this.lib.project(projectId);
    const rs = (await this.rounds(projectId)).filter(
      (r) => r.trade === trade && !isLocked(r.status),
    );
    let removed = 0;
    for (const r of rs) {
      const left = readLines(r).filter((l) => l.state !== 'WAIT');
      if (!left.length && r.status === 'REQUESTED' && r.amount === 0) {
        await this.prisma.expense.delete({ where: { id: r.id } });
        removed++;
      } else if (left.length) await this.writeLines(r, left);
      else
        await this.prisma.expense.update({
          where: { id: r.id },
          data: { lines: [], item: `${r.trade} 발주` },
        });
    }
    await this.audit.log({
      actor: u,
      action: 'deal.order.clear',
      target: 'Project',
      targetId: projectId,
      diff: { trade, removedRounds: removed },
    });
    return this.list(u, projectId);
  }

  async sortTrades(u: AuthUser, projectId: string, ids: string[]) {
    await this.lib.project(projectId);
    await this.store.setTradeSort(projectId, [...new Set(ids)].slice(0, 200));
    return { ok: true };
  }

  /* ───────── 회사 공통 ───────── */

  async config() {
    const [order, pay, packs] = await Promise.all([
      this.store.setting<OrderCopyConfig>(
        DEAL_KEY.copy('order'),
        ORDER_COPY_DEFAULT,
      ),
      this.store.setting<OrderCopyConfig>(
        DEAL_KEY.copy('pay'),
        PAY_COPY_DEFAULT,
      ),
      this.home.warehouse(),
    ]);
    return { order, pay, warehouseSort: packs.map((p) => p.id) };
  }

  async setCopy(u: AuthUser, kind: 'order' | 'pay', d: CopyConfigDto) {
    await this.store.put(u, DEAL_KEY.copy(kind), {
      hello: d.hello,
      bye: d.bye,
      show: [...new Set(d.show)],
    });
    await this.audit.log({
      actor: u,
      action: 'deal.copy',
      target: 'Setting',
      targetId: DEAL_KEY.copy(kind),
    });
    return this.config();
  }

  /** 발주 창고 묶음 고치기 (home 묶음의 창고를 같이 쓴다) */
  savePack(u: AuthUser, id: string, d: HomeWarehouseDto) {
    return this.home.savePack(u, id, d);
  }

  /** 창고 묶음 순서 (HomeWarehousePack.sort) */
  async sortPacks(u: AuthUser, ids: string[]) {
    const have = await this.prisma.homeWarehousePack.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    const ok = new Set(have.map((h) => h.id));
    const list = [...new Set(ids)].filter((i) => ok.has(i));
    await this.prisma.$transaction(
      list.map((id, i) =>
        this.prisma.homeWarehousePack.update({
          where: { id },
          data: { sort: i },
        }),
      ),
    );
    await this.audit.log({
      actor: u,
      action: 'warehouse.sort',
      target: 'HomeWarehousePack',
      diff: { count: list.length },
    });
    return { ok: true };
  }

  /** 회사 공정 목록 · 색 (공정 관리 화면이 board.trades · board.colors 에 저장한다고 본다) */
  async trades() {
    const [saved, colors] = await Promise.all([
      this.store.setting<BoardTrade[] | null>(DEAL_KEY.boardTrades, null),
      this.store.setting<Partial<BoardColors>>(DEAL_KEY.boardColors, {}),
    ]);
    const all = mergeTrades(saved);
    return {
      names: all.filter((t) => !t.off).map((t) => t.name),
      all,
      colors: { ...BOARD_COLORS_DEFAULT, ...colors },
    };
  }
}

const lineCore = (l: LineCore): LineCore => ({
  name: l.name,
  brand: l.brand,
  spec: l.spec,
  unit: l.unit,
  qty: l.qty,
});

function newLine(l: OrderItemDto, ref: string): DealLine {
  return {
    ref,
    name: l.name.trim(),
    brand: l.brand?.trim() ?? '',
    spec: l.spec?.trim() ?? '',
    unit: l.unit?.trim() || '개',
    qty: l.qty && l.qty > 0 ? l.qty : 1,
    note: l.note?.trim() ?? '',
    state: 'WAIT',
    sub: false,
    cost: 0,
    finishId: null,
    snap: null,
  };
}
