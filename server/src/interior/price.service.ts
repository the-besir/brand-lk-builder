import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PriceItem } from '@prisma/client';
import { TRADES } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 86_400_000;
const keyOf = (x: {
  trade: string;
  name: string;
  spec?: string | null;
  unit: string;
}) => `${x.trade}|${x.name.trim()}|${(x.spec ?? '').trim()}|${x.unit}`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const tradeOrder = (t: string) => {
  const i = (TRADES as readonly string[]).indexOf(t);
  return i < 0 ? 99 : i;
};

export interface PriceItemInput {
  trade: string;
  space?: string;
  name: string;
  spec?: string | null;
  unit: string;
  price: number;
  cost?: number;
  basis?: string;
  qty?: number;
  memo?: string | null;
  active?: boolean;
}
export interface TemplateInput {
  name: string;
  desc?: string | null;
  active?: boolean;
  items: { priceItemId: string; space: string; basis: string; qty: number }[];
}

/**
 * 견적 단가표 · 표준 견적 템플릿 (메뉴 mat, 견적 편집에서 꺼내 쓰기는 studio).
 * 원가는 원가 열람 권한이 있을 때만 주고 받는다. 단가마다 최근 180일 견적에 쓴 평균 단가를 같이 보인다.
 */
@Injectable()
export class PriceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private view(u: AuthUser, p: PriceItem) {
    const { cost, ...rest } = p;
    return u.canSeeCost ? { ...rest, cost } : rest;
  }

  /** 최근 견적(180일)에 같은 공종 · 품명 · 규격 · 단위로 쓴 단가 */
  private async recent() {
    const rows = await this.prisma.estimateItem.findMany({
      where: { estimate: { date: { gte: new Date(Date.now() - 180 * DAY) } } },
      select: { trade: true, name: true, spec: true, unit: true, price: true },
    });
    const m = new Map<string, number[]>();
    for (const r of rows) {
      const k = keyOf(r);
      const a = m.get(k) ?? [];
      a.push(r.price);
      m.set(k, a);
    }
    return m;
  }

  async items(u: AuthUser, all = false) {
    const [rows, recent] = await Promise.all([
      this.prisma.priceItem.findMany({
        where: all ? {} : { active: true },
        include: { _count: { select: { templates: true } } },
      }),
      this.recent(),
    ]);
    rows.sort(
      (a, b) =>
        tradeOrder(a.trade) - tradeOrder(b.trade) ||
        a.name.localeCompare(b.name, 'ko'),
    );
    return rows.map(({ _count, ...p }) => {
      const xs = recent.get(keyOf(p)) ?? [];
      return {
        ...this.view(u, p),
        templateCount: _count.templates,
        recent: xs.length
          ? {
              count: xs.length,
              avg: Math.round(xs.reduce((a, x) => a + x, 0) / xs.length),
            }
          : null,
      };
    });
  }

  private data(u: AuthUser, d: Partial<PriceItemInput>) {
    return {
      trade: d.trade,
      space: d.space?.trim() || undefined,
      name: d.name?.trim(),
      spec: d.spec === undefined ? undefined : d.spec?.trim() || null,
      unit: d.unit?.trim(),
      price: d.price,
      // 원가는 원가 열람 권한이 있을 때만 바꾼다
      cost: u.canSeeCost ? d.cost : undefined,
      basis: d.basis,
      qty: d.qty,
      memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
      active: d.active,
    };
  }

  async create(u: AuthUser, d: PriceItemInput) {
    const p = await this.prisma.priceItem.create({
      data: { ...this.data(u, d), trade: d.trade, name: d.name.trim() },
    });
    await this.audit.log({
      actor: u,
      action: 'price.create',
      target: 'PriceItem',
      targetId: p.id,
      diff: { trade: p.trade, name: p.name, price: p.price },
    });
    return this.view(u, p);
  }

  async update(u: AuthUser, id: string, d: Partial<PriceItemInput>) {
    const before = await this.prisma.priceItem.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('단가 항목을 찾지 못했어요.');
    const p = await this.prisma.priceItem.update({
      where: { id },
      data: this.data(u, d),
    });
    await this.audit.log({
      actor: u,
      action: 'price.update',
      target: 'PriceItem',
      targetId: id,
      diff: {
        name: p.name,
        ...(d.price !== undefined && d.price !== before.price
          ? { price: [before.price, d.price] }
          : {}),
        ...(u.canSeeCost && d.cost !== undefined && d.cost !== before.cost
          ? { cost: '(변경)' }
          : {}),
      },
    });
    return this.view(u, p);
  }

  /** 지우기: 템플릿에 들어 있으면 템플릿 줄도 같이 빠진다 */
  async remove(u: AuthUser, id: string) {
    const p = await this.prisma.priceItem.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('단가 항목을 찾지 못했어요.');
    await this.prisma.priceItem.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'price.delete',
      target: 'PriceItem',
      targetId: id,
      diff: { trade: p.trade, name: p.name },
    });
    return { ok: true };
  }

  /** 지난 1년 견적에서 단가표 만들기: 같은 공종 · 품명 · 규격 · 단위끼리 묶어 단가 · 원가 가운데값으로, 이미 있는 건 건너뛴다 */
  async importFromEstimates(u: AuthUser) {
    const rows = await this.prisma.estimateItem.findMany({
      where: { estimate: { date: { gte: new Date(Date.now() - 365 * DAY) } } },
      select: {
        trade: true,
        space: true,
        name: true,
        spec: true,
        unit: true,
        price: true,
        cost: true,
      },
    });
    const have = new Set(
      (
        await this.prisma.priceItem.findMany({
          select: { trade: true, name: true, spec: true, unit: true },
        })
      ).map(keyOf),
    );
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      if (!r.name.trim() || r.price <= 0) continue;
      const k = keyOf(r);
      if (have.has(k)) continue;
      const g = groups.get(k) ?? [];
      g.push(r);
      groups.set(k, g);
    }
    const data = [...groups.values()].map((g) => {
      const spaces = new Map<string, number>();
      for (const r of g) spaces.set(r.space, (spaces.get(r.space) ?? 0) + 1);
      return {
        trade: g[0].trade,
        space: [...spaces.entries()].sort((a, b) => b[1] - a[1])[0][0],
        name: g[0].name.trim(),
        spec: g[0].spec?.trim() || null,
        unit: g[0].unit,
        price: median(g.map((r) => r.price)),
        cost: median(g.map((r) => r.cost)),
        memo: `지난 견적 ${g.length}건에서 가져옴`,
      };
    });
    if (data.length) await this.prisma.priceItem.createMany({ data });
    await this.audit.log({
      actor: u,
      action: 'price.import',
      target: 'PriceItem',
      targetId: 'import',
      diff: { created: data.length, scanned: rows.length },
    });
    return { created: data.length, scanned: rows.length };
  }

  // ───────────── 템플릿 ─────────────

  async templates(u: AuthUser, all = false) {
    const ts = await this.prisma.estimateTemplate.findMany({
      where: all ? {} : { active: true },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      include: {
        items: { orderBy: { sort: 'asc' }, include: { priceItem: true } },
      },
    });
    return ts.map(({ items, ...t }) => {
      const lines = items.map((i) => ({
        id: i.id,
        priceItemId: i.priceItemId,
        space: i.space,
        basis: i.basis,
        qty: i.qty,
        trade: i.priceItem.trade,
        name: i.priceItem.name,
        spec: i.priceItem.spec,
        unit: i.priceItem.unit,
        price: i.priceItem.price,
        active: i.priceItem.active,
        ...(u.canSeeCost ? { cost: i.priceItem.cost } : {}),
      }));
      return { ...t, lines };
    });
  }

  private async checkItems(items: TemplateInput['items']) {
    const ids = [...new Set(items.map((i) => i.priceItemId))];
    const n = await this.prisma.priceItem.count({ where: { id: { in: ids } } });
    if (n !== ids.length)
      throw new BadRequestException(
        '단가표에 없는 항목이 들어 있어요. 화면을 새로 고쳐 주세요.',
      );
  }

  async createTemplate(u: AuthUser, d: TemplateInput) {
    await this.checkItems(d.items);
    const t = await this.prisma.estimateTemplate.create({
      data: {
        name: d.name.trim(),
        desc: d.desc?.trim() || null,
        items: {
          create: d.items.map((i, sort) => ({
            sort,
            priceItemId: i.priceItemId,
            space: i.space.trim() || '공통',
            basis: i.basis,
            qty: i.qty,
          })),
        },
      },
    });
    await this.audit.log({
      actor: u,
      action: 'template.create',
      target: 'EstimateTemplate',
      targetId: t.id,
      diff: { name: t.name, items: d.items.length },
    });
    return this.templateOne(u, t.id);
  }

  async updateTemplate(u: AuthUser, id: string, d: TemplateInput) {
    const t = await this.prisma.estimateTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('템플릿을 찾지 못했어요.');
    await this.checkItems(d.items);
    await this.prisma.$transaction([
      this.prisma.estimateTemplateItem.deleteMany({
        where: { templateId: id },
      }),
      this.prisma.estimateTemplate.update({
        where: { id },
        data: {
          name: d.name.trim(),
          desc: d.desc?.trim() || null,
          active: d.active,
          items: {
            create: d.items.map((i, sort) => ({
              sort,
              priceItemId: i.priceItemId,
              space: i.space.trim() || '공통',
              basis: i.basis,
              qty: i.qty,
            })),
          },
        },
      }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'template.update',
      target: 'EstimateTemplate',
      targetId: id,
      diff: { name: d.name, items: d.items.length, active: d.active },
    });
    return this.templateOne(u, id);
  }

  async removeTemplate(u: AuthUser, id: string) {
    const t = await this.prisma.estimateTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('템플릿을 찾지 못했어요.');
    await this.prisma.estimateTemplate.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'template.delete',
      target: 'EstimateTemplate',
      targetId: id,
      diff: { name: t.name },
    });
    return { ok: true };
  }

  /**
   * 견적 하나를 템플릿으로: 줄마다 단가표에서 같은 항목을 찾고 없으면 만든다(그 견적 단가 · 원가로).
   * 단위가 '평'이고 문의에 평형이 있으면 평형 비례(수량 ÷ 평형)로 바꾼다.
   */
  async fromEstimate(u: AuthUser, estimateId: string, name: string) {
    const e = await this.prisma.estimate.findUnique({
      where: { id: estimateId },
      include: {
        items: { orderBy: { sort: 'asc' } },
        lead: { select: { areaPyeong: true } },
      },
    });
    if (!e) throw new NotFoundException('견적을 찾지 못했어요.');
    if (!e.items.length) throw new BadRequestException('줄이 없는 견적이에요.');
    const py = e.lead.areaPyeong;
    const existing = await this.prisma.priceItem.findMany();
    const byKey = new Map(existing.map((p) => [keyOf(p), p]));
    let created = 0;
    const lines: TemplateInput['items'] = [];
    for (const it of e.items) {
      const k = keyOf(it);
      let p = byKey.get(k);
      if (!p) {
        p = await this.prisma.priceItem.create({
          data: {
            trade: it.trade,
            space: it.space,
            name: it.name.trim(),
            spec: it.spec?.trim() || null,
            unit: it.unit,
            price: it.price,
            cost: it.cost,
            memo: `견적 ${e.no}에서 가져옴`,
          },
        });
        byKey.set(k, p);
        created++;
      }
      const perPyeong = it.unit === '평' && !!py;
      lines.push({
        priceItemId: p.id,
        space: it.space,
        basis: perPyeong ? 'PYEONG' : 'EA',
        qty: perPyeong ? Math.round((it.qty / py) * 1000) / 1000 : it.qty,
      });
    }
    const t = await this.createTemplate(u, {
      name: name.trim() || `${e.title} 템플릿`,
      desc: `견적 ${e.no} v${e.version}에서 만듦${py ? ` (${py}평 기준)` : ''}`,
      items: lines,
    });
    return { template: t, created };
  }

  private async templateOne(u: AuthUser, id: string) {
    const all = await this.templates(u, true);
    return all.find((t) => t.id === id)!;
  }

  /** 견적 편집에서 꺼내 쓰기: 쓰는 단가 항목 · 템플릿 */
  async catalog(u: AuthUser) {
    const [items, templates] = await Promise.all([
      this.items(u),
      this.templates(u),
    ]);
    return { items, templates };
  }
}
