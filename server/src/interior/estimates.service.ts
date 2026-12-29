import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type EstimateStatus } from '@prisma/client';
import { estimateExtra, estimateTotals } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateEstimateDto,
  EstimateItemDto,
  SaveEstimateDto,
} from './estimate.dto';

type Item = Prisma.EstimateItemGetPayload<object>;
type Tx = Prisma.TransactionClient;

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);

/** 오늘 날짜(한국 시간) YYYY-MM-DD */
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 원가 열람 권한이 없으면 줄의 cost 를 빼고, 합계의 원가 · 이익도 null */
function items(rows: Item[], canSeeCost: boolean) {
  return rows.map(({ cost, ...r }) => (canSeeCost ? { ...r, cost } : r));
}

function totals(
  rows: Pick<Item, 'qty' | 'price' | 'cost'>[],
  discountPct: number,
  canSeeCost: boolean,
) {
  return estimateTotals(
    rows.map((r) => ({
      qty: r.qty,
      price: r.price,
      ...(canSeeCost ? { cost: r.cost } : {}),
    })),
    discountPct,
  );
}

const listInclude = {
  lead: { select: { id: true, name: true, siteName: true, address: true } },
  items: { select: { qty: true, price: true, cost: true } },
} satisfies Prisma.EstimateInclude;

/** 견적서 (메뉴 studio). 문의 하나에 버전 여러 개, 계약 전환 때 현장으로 이어진다 */
@Injectable()
export class EstimatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** 목록 (문의 하나 또는 전체). 줄은 빼고 합계만 */
  async list(u: AuthUser, q: { leadId?: string; status?: string }) {
    const rows = await this.prisma.estimate.findMany({
      where: {
        ...(q.leadId ? { leadId: q.leadId } : {}),
        ...(q.status ? { status: q.status as EstimateStatus } : {}),
      },
      include: listInclude,
      orderBy: q.leadId
        ? { version: 'desc' }
        : [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    return rows.map(
      ({ items: its, linkTokenHash: _h, linkTokenEnc: _t, ...e }) => ({
        ...e,
        itemCount: its.length,
        totals: totals(its, e.discountPct, u.canSeeCost),
      }),
    );
  }

  async get(u: AuthUser, id: string) {
    const e = await this.prisma.estimate.findUnique({
      where: { id },
      include: {
        lead: {
          select: {
            id: true,
            name: true,
            siteName: true,
            address: true,
            areaPyeong: true,
          },
        },
        items: { orderBy: { sort: 'asc' } },
        projects: { select: { id: true, name: true } },
      },
    });
    if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
    const author = e.by
      ? await this.prisma.user.findUnique({
          where: { id: e.by },
          select: { name: true },
        })
      : null;
    // 손님 링크 토큰은 따로(estimates/:id/link) 준다
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { linkTokenHash, linkTokenEnc, ...rest } = e;
    return {
      ...rest,
      byName: author?.name ?? null,
      items: items(e.items, u.canSeeCost),
      totals: totals(e.items, e.discountPct, u.canSeeCost),
    };
  }

  /** 견적을 보내면 상담 초기 단계의 문의는 '견적 발송'으로 */
  private async leadQuoted(leadId: string, from: string, by: string | null) {
    if (!['NEW', 'APPOINTMENT', 'SURVEY'].includes(from)) return;
    await this.prisma.$transaction([
      this.prisma.lead.update({
        where: { id: leadId },
        data: { status: 'QUOTED' },
      }),
      this.prisma.leadEvent.create({
        data: { leadId, kind: 'status', from, to: 'QUOTED', by },
      }),
    ]);
  }

  /** 새 버전. copyFrom 이 있으면 그 버전의 줄 · 할인 · 비고를 그대로 복사(원가 포함). 새 버전은 늘 작성중 */
  async create(u: AuthUser, d: CreateEstimateDto) {
    const lead = await this.prisma.lead.findUnique({
      where: { id: d.leadId },
      select: { id: true, name: true, siteName: true, areaPyeong: true },
    });
    if (!lead) throw new NotFoundException('문의를 찾지 못했어요.');
    const src = d.copyFrom
      ? await this.prisma.estimate.findFirst({
          where: { id: d.copyFrom, leadId: d.leadId },
          include: { items: { orderBy: { sort: 'asc' } } },
        })
      : null;
    if (d.copyFrom && !src)
      throw new NotFoundException('복사할 견적을 찾지 못했어요.');

    const e = await this.withNumber(async (tx, next) => {
      const [first, last] = await Promise.all([
        tx.estimate.findFirst({
          where: { leadId: d.leadId },
          orderBy: { version: 'asc' },
          select: { no: true },
        }),
        tx.estimate.findFirst({
          where: { leadId: d.leadId },
          orderBy: { version: 'desc' },
          select: { version: true },
        }),
      ]);
      const version = (last?.version ?? 0) + 1;
      // 같은 문의의 새 버전은 첫 견적 번호를 그대로 쓰고 차수(version)만 올린다
      const no = first?.no ?? (await next());
      const title =
        d.title?.trim() ||
        src?.title ||
        [
          lead.siteName,
          lead.areaPyeong ? `${lead.areaPyeong}평` : '',
          lead.name,
        ]
          .filter(Boolean)
          .join(' ') + ' 인테리어 견적';
      return tx.estimate.create({
        data: {
          no,
          leadId: d.leadId,
          version,
          title,
          date: day(kstToday()),
          discountPct: src?.discountPct ?? 0,
          memo: src?.memo ?? null,
          by: u.id,
          items: src
            ? {
                create: src.items.map(
                  ({ id: _id, estimateId: _e, ...it }) => it,
                ),
              }
            : undefined,
        },
      });
    });
    await this.audit.log({
      actor: u,
      action: 'estimate.create',
      target: 'Estimate',
      targetId: e.id,
      diff: {
        no: e.no,
        leadId: d.leadId,
        version: e.version,
        copyFrom: d.copyFrom,
      },
    });
    return this.get(u, e.id);
  }

  /**
   * 저장: 머리 정보와 줄을 통째로 바꾼다. 계약된 견적은 고치지 않는다(새 버전으로 복사해서 고친다).
   * 원가 열람 권한이 없으면 보낸 cost 는 무시하고, 같은 id 줄의 원가를 그대로 둔다.
   */
  async save(u: AuthUser, id: string, d: SaveEstimateDto) {
    const e = await this.prisma.estimate.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
    if (e.status === 'CONTRACTED')
      throw new BadRequestException(
        '계약된 견적은 고칠 수 없어요. 새 버전으로 복사해서 고쳐 주세요.',
      );
    const was = estimateExtra(e.externalRef);
    const rev = was.rev ?? 0;
    if (d.base !== undefined && d.base !== rev)
      throw new ConflictException(
        '다른 사람이 먼저 이 견적을 저장했어요. 새로 불러온 뒤 다시 고쳐 주세요.',
      );
    const oldCost = new Map(e.items.map((x) => [x.id, x.cost]));
    // 라이브러리 줄: 있는 품목인지 보고, 새 줄의 원가는 라이브러리 원가로 채운다(원가를 못 보는 사람이 넣어도)
    const mids = [
      ...new Set(
        d.items.map((it) => it.materialId).filter((x): x is string => !!x),
      ),
    ];
    const mats = mids.length
      ? await this.prisma.material.findMany({
          where: { id: { in: mids } },
          select: { id: true, cost: true },
        })
      : [];
    const matCost = new Map(mats.map((m) => [m.id, m.cost ?? 0]));
    // 단가표 · 템플릿에서 넣은 새 줄도 원가를 단가표 원가로 채운다
    const pids = [
      ...new Set(
        d.items
          .filter((it) => !it.id && it.priceItemId)
          .map((it) => it.priceItemId!),
      ),
    ];
    const prices = pids.length
      ? await this.prisma.priceItem.findMany({
          where: { id: { in: pids } },
          select: { id: true, cost: true },
        })
      : [];
    const priceCost = new Map(prices.map((p) => [p.id, p.cost]));
    const libCost = (it: EstimateItemDto) =>
      it.id
        ? undefined
        : it.materialId
          ? matCost.get(it.materialId)
          : it.priceItemId
            ? priceCost.get(it.priceItemId)
            : undefined;
    const rows = d.items.map((it: EstimateItemDto, i) => ({
      estimateId: id,
      sort: i,
      space: it.space.trim(),
      trade: it.trade.trim(),
      name: it.name.trim(),
      spec: it.spec?.trim() || null,
      unit: it.unit.trim(),
      qty: it.qty,
      price: it.price,
      cost: u.canSeeCost
        ? (it.cost ??
          (it.id ? oldCost.get(it.id) : undefined) ??
          libCost(it) ??
          0)
        : ((it.id ? oldCost.get(it.id) : undefined) ?? libCost(it) ?? 0),
      materialId:
        it.materialId && matCost.has(it.materialId) ? it.materialId : null,
    }));
    await this.prisma.$transaction([
      this.prisma.estimateItem.deleteMany({ where: { estimateId: id } }),
      this.prisma.estimateItem.createMany({ data: rows }),
      this.prisma.estimate.update({
        where: { id },
        data: {
          title: d.title.trim(),
          date: day(d.date),
          discountPct: d.discountPct,
          memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
          externalRef: withExtra(e.externalRef, {
            rev: rev + 1,
            ...(d.extra
              ? {
                  vatIn: d.extra.vatIn || undefined,
                  cut: d.extra.cut || undefined,
                  fees: d.extra.fees?.length
                    ? d.extra.fees.map((f) => ({
                        name: f.name.trim(),
                        rate: f.rate,
                      }))
                    : undefined,
                }
              : {}),
          }),
        },
      }),
    ]);
    const t = estimateTotals(rows, d.discountPct, {
      vatIn: d.extra ? d.extra.vatIn : was.vatIn,
      cut: d.extra ? d.extra.cut : was.cut,
    });
    await this.audit.log({
      actor: u,
      action: 'estimate.save',
      target: 'Estimate',
      targetId: id,
      diff: { no: e.no, items: rows.length, supply: t.supply },
    });
    return this.get(u, id);
  }

  /**
   * 상태 바꾸기 (작성중 ↔ 발송). '계약'은 계약 전환으로만 된다.
   * 발송으로 바꾸면 문의가 아직 신규 · 상담 예약 · 실측이면 '견적 발송'으로 (명세 상태 흐름)
   */
  async setStatus(u: AuthUser, id: string, status: EstimateStatus) {
    const e = await this.prisma.estimate.findUnique({
      where: { id },
      include: { lead: { select: { status: true } } },
    });
    if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
    if (status === 'CONTRACTED' || e.status === 'CONTRACTED')
      throw new BadRequestException(
        "'계약'은 손님 상담 창의 계약 전환에서 바뀌어요.",
      );
    if (status === e.status) return this.get(u, id);
    await this.prisma.estimate.update({ where: { id }, data: { status } });
    if (status === 'SENT') await this.leadQuoted(e.leadId, e.lead.status, u.id);
    await this.audit.log({
      actor: u,
      action: 'estimate.status',
      target: 'Estimate',
      targetId: id,
      diff: { no: e.no, from: e.status, to: status },
    });
    return this.get(u, id);
  }

  async remove(u: AuthUser, id: string) {
    const e = await this.prisma.estimate.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
    if (e.status === 'CONTRACTED')
      throw new BadRequestException('계약된 견적은 지울 수 없어요.');
    await this.prisma.estimate.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'estimate.delete',
      target: 'Estimate',
      targetId: id,
      diff: { no: e.no, leadId: e.leadId, version: e.version },
    });
  }

  /**
   * 견적 번호 LK-YYMM-NNN (한국 시간 기준 달마다 001부터). 같은 문의의 버전끼리 번호를 나눠 쓰므로
   * 번호에 유일 제약이 없다: 번호 매기기를 잠금(pg_advisory_xact_lock)으로 한 줄로 세운다.
   * 마지막으로 준 번호는 Setting 'estimate.seq.YYMM' 에 남겨 지운 견적 번호를 다시 쓰지 않는다.
   * next() 는 새 문의 첫 견적일 때만 부른다. 같은 문의에 동시에 만들어 차수가 겹치면 다시 한다
   */
  private async withNumber<T>(
    fn: (tx: Tx, next: () => Promise<string>) => Promise<T>,
  ) {
    const ym = kstToday().slice(2, 7).replace('-', '');
    const prefix = `LK-${ym}-`;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('estimate.no'))`;
          const next = async () => {
            // 이 달에 마지막으로 준 번호(지운 견적 번호 포함)와 남은 견적 중 가장 큰 번호 다음.
            // 지운 견적 번호를 다른 손님에게 다시 주지 않는다
            const key = `estimate.seq.${ym}`;
            const [last, seq] = await Promise.all([
              tx.estimate.findFirst({
                where: { no: { startsWith: prefix } },
                orderBy: { no: 'desc' },
                select: { no: true },
              }),
              tx.setting.findUnique({ where: { key } }),
            ]);
            const used = Number((seq?.value as { n?: unknown } | null)?.n);
            const n =
              Math.max(
                last ? Number(last.no.slice(prefix.length)) || 0 : 0,
                Number.isFinite(used) ? used : 0,
              ) + 1;
            await tx.setting.upsert({
              where: { key },
              create: { key, value: { n } },
              update: { value: { n } },
            });
            return `${prefix}${String(n).padStart(3, '0')}`;
          };
          return fn(tx, next);
        });
      } catch (err) {
        if (
          attempt < 4 &&
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        )
          continue;
        throw err;
      }
    }
  }
}

/** externalRef.extra 의 값만 바꾼다 (다른 키 · 차수 이름 · 대체됨 표시는 그대로, undefined 는 지운다) */
function withExtra(ref: unknown, patch: Record<string, unknown>) {
  const base = (ref && typeof ref === 'object' ? ref : {}) as Record<
    string,
    unknown
  >;
  const extra = { ...estimateExtra(ref), ...patch } as Record<string, unknown>;
  for (const k of Object.keys(extra))
    if (extra[k] === undefined) delete extra[k];
  return { ...base, extra } as Prisma.InputJsonValue;
}
