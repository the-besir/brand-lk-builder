import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ESTIMATE_STATUS, estimateTotals } from '@the-besir/shared';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { matchNames, pathTarget, searchWords } from './assistant-lib';

const ITEM_CAP = 200;

type EstRow = Prisma.EstimateGetPayload<{
  include: { items: true; lead: { select: { name: true; siteName: true } } };
}>;

/** 견적을 고르는 데 쓴 단서 */
export type EstimateFrom = 'path' | 'name' | 'none';

/**
 * AI 비서의 견적 자료: 고칠 대상 견적(지금 화면 → 질문에 나온 이름 → 최근 견적 목록 순으로 찾는다)과
 * 질문 낱말로 찾은 회사 단가표 · 마감재 라이브러리 단가. 원가는 canSeeCost 일 때만 넣는다
 */
@Injectable()
export class AssistantEstimates {
  constructor(private readonly prisma: PrismaService) {}

  async context(
    u: AuthUser,
    q: { path?: string; text: string; question: string },
  ) {
    const out: Record<string, unknown> = {};
    const found = await this.target(q.path, q.text);
    if (found.target) {
      out.estimate = this.view(u, found.target, found.from);
      if (found.contracted) out.contractedEstimate = found.contracted;
      out.versions = await this.versions(found.target.leadId);
    } else if (found.choices?.length) {
      out.estimateChoices = found.choices;
    } else {
      out.recentEstimates = await this.recent();
    }
    const prices = await this.prices(u, q.question);
    if (prices.priceItems.length) out.priceItems = prices.priceItems;
    if (prices.materials.length) out.materials = prices.materials;
    return out;
  }

  /* ───────── 대상 찾기 ───────── */

  private load(where: Prisma.EstimateWhereInput) {
    return this.prisma.estimate.findFirst({
      where,
      orderBy: { version: 'desc' },
      include: {
        items: { orderBy: { sort: 'asc' } },
        lead: { select: { name: true, siteName: true } },
      },
    });
  }

  /** 현장 → 계약 견적, 없으면 그 문의의 마지막 버전 */
  private async ofProject(id: string) {
    const p = await this.prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { estimateId: true, leadId: true },
    });
    if (!p) return null;
    if (p.estimateId) return this.load({ id: p.estimateId });
    return p.leadId ? this.load({ leadId: p.leadId }) : null;
  }

  async target(
    path: string | undefined,
    text: string,
  ): Promise<{
    target: EstRow | null;
    from: EstimateFrom;
    contracted?: string;
    choices?: unknown[];
  }> {
    let base: EstRow | null = null;
    let from: EstimateFrom = 'none';
    const pt = pathTarget(path);
    if (pt) {
      if (pt.kind === 'estimate') base = await this.load({ id: pt.id });
      else if (pt.kind === 'project') base = await this.ofProject(pt.id);
      else if (pt.kind === 'lead') base = await this.load({ leadId: pt.id });
      else {
        const d = await this.prisma.design.findUnique({
          where: { id: pt.id },
          select: { leadId: true },
        });
        if (d) base = await this.load({ leadId: d.leadId });
      }
      if (base) from = 'path';
    }
    if (!base) {
      const hits = await this.byName(text);
      if (hits.length === 1) {
        const h = hits[0];
        base = h.projectId
          ? await this.ofProject(h.projectId)
          : await this.load({ leadId: h.leadId });
        if (base) from = 'name';
      } else if (hits.length > 1) {
        return {
          target: null,
          from: 'none',
          choices: await this.choices(hits),
        };
      }
    }
    if (!base) return { target: null, from: 'none' };
    // 계약 견적 뒤에 작성중 · 발송 버전이 있으면 그것을 고친다
    if (base.status === 'CONTRACTED') {
      const later = await this.load({
        leadId: base.leadId,
        version: { gt: base.version },
        status: { not: 'CONTRACTED' },
      });
      if (later)
        return {
          target: later,
          from,
          contracted: `${base.no} v${base.version}`,
        };
    }
    return { target: base, from };
  }

  /** 질문 · 최근 대화에 이름이 나온 현장 · 문의 */
  private async byName(text: string) {
    const [ps, ls] = await Promise.all([
      this.prisma.project.findMany({
        where: { deletedAt: null },
        orderBy: { updatedAt: 'desc' },
        take: 300,
        select: {
          id: true,
          name: true,
          alias: true,
          customerName: true,
          leadId: true,
        },
      }),
      this.prisma.lead.findMany({
        where: { estimates: { some: {} } },
        orderBy: { updatedAt: 'desc' },
        take: 300,
        select: { id: true, name: true, siteName: true },
      }),
    ]);
    const withProject = new Set(ps.map((p) => p.leadId).filter(Boolean));
    const cands = [
      ...ps.map((p) => ({
        projectId: p.id,
        leadId: p.leadId ?? '',
        label: p.alias || p.name,
        names: [p.alias, p.name, p.customerName],
      })),
      // 현장이 된 문의는 현장 쪽으로만 찾는다
      ...ls
        .filter((l) => !withProject.has(l.id))
        .map((l) => ({
          projectId: null as string | null,
          leadId: l.id,
          label: l.siteName ? `${l.siteName} ${l.name}` : l.name,
          names: [l.name, l.siteName],
        })),
    ];
    return matchNames(text, cands).slice(0, 5);
  }

  private async choices(hits: { leadId: string; label: string }[]) {
    const out: unknown[] = [];
    for (const h of hits) {
      const e = h.leadId ? await this.load({ leadId: h.leadId }) : null;
      out.push({
        name: h.label,
        latest: e
          ? `${e.no} v${e.version} (${ESTIMATE_STATUS[e.status]})`
          : '견적 없음',
      });
    }
    return out;
  }

  /* ───────── 보이는 모양 ───────── */

  view(u: AuthUser, e: EstRow, from: EstimateFrom) {
    const cost = u.canSeeCost;
    const t = estimateTotals(
      e.items.map((i) => ({
        qty: i.qty,
        price: i.price,
        ...(cost ? { cost: i.cost } : {}),
      })),
      e.discountPct,
    );
    return {
      id: e.id,
      no: e.no,
      version: e.version,
      status: ESTIMATE_STATUS[e.status],
      title: e.title,
      customer: e.lead.name,
      site: e.lead.siteName ?? undefined,
      foundBy: from === 'path' ? '지금 보는 화면' : '질문에 나온 이름',
      discountPct: e.discountPct || undefined,
      memo: e.memo ?? undefined,
      totals: {
        sale: t.sale,
        discount: t.discount || undefined,
        supply: t.supply,
        vat: t.vat,
        total: t.total,
        ...(cost ? { cost: t.cost, profit: t.profit } : {}),
      },
      spaces: [...new Set(e.items.map((i) => i.space))],
      items: e.items.slice(0, ITEM_CAP).map((i) => ({
        id: i.id,
        space: i.space,
        trade: i.trade,
        name: i.name,
        spec: i.spec ?? undefined,
        unit: i.unit,
        qty: i.qty,
        price: i.price,
        ...(cost ? { cost: i.cost } : {}),
      })),
      ...(e.items.length > ITEM_CAP
        ? { itemsOmitted: e.items.length - ITEM_CAP }
        : {}),
    };
  }

  private async versions(leadId: string) {
    const es = await this.prisma.estimate.findMany({
      where: { leadId },
      orderBy: { version: 'desc' },
      take: 10,
      select: {
        id: true,
        no: true,
        version: true,
        status: true,
        title: true,
        discountPct: true,
        items: { select: { qty: true, price: true } },
      },
    });
    return es.map((e) => ({
      id: e.id,
      no: e.no,
      version: e.version,
      status: ESTIMATE_STATUS[e.status],
      supply: estimateTotals(e.items, e.discountPct).supply,
    }));
  }

  private async recent() {
    const es = await this.prisma.estimate.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 10,
      select: {
        id: true,
        no: true,
        version: true,
        status: true,
        title: true,
        discountPct: true,
        lead: { select: { name: true } },
        items: { select: { qty: true, price: true } },
      },
    });
    return es.map((e) => {
      const t = estimateTotals(e.items, e.discountPct);
      return {
        id: e.id,
        no: e.no,
        version: e.version,
        title: e.title,
        customer: e.lead.name,
        status: ESTIMATE_STATUS[e.status],
        supply: t.supply,
        total: t.total,
      };
    });
  }

  /* ───────── 단가 찾기 ───────── */

  async prices(u: AuthUser, question: string) {
    const words = searchWords(question);
    if (!words.length) return { priceItems: [], materials: [] };
    const cost = u.canSeeCost;
    const like = (f: string) =>
      words.map((w) => ({
        [f]: { contains: w, mode: 'insensitive' as const },
      }));
    const [ps, ms] = await Promise.all([
      this.prisma.priceItem.findMany({
        where: { active: true, OR: [...like('name'), ...like('spec')] },
        take: 60,
        select: {
          id: true,
          trade: true,
          space: true,
          name: true,
          spec: true,
          unit: true,
          price: true,
          cost: true,
        },
      }),
      this.prisma.material.findMany({
        where: {
          active: true,
          OR: [...like('name'), ...like('spec'), ...like('category')],
        },
        take: 40,
        select: {
          id: true,
          category: true,
          brand: true,
          name: true,
          spec: true,
          unit: true,
          price: true,
          cost: true,
        },
      }),
    ]);
    const score = (s: string) =>
      words.reduce((n, w) => n + (s.includes(w) ? 1 : 0), 0);
    const top = <T extends { name: string; spec: string | null }>(
      xs: T[],
      n: number,
    ) =>
      xs
        .map((x) => ({ x, s: score(`${x.name} ${x.spec ?? ''}`) }))
        .sort((a, b) => b.s - a.s)
        .slice(0, n)
        .map((r) => r.x);
    return {
      priceItems: top(ps, 20).map((p) => ({
        priceItemId: p.id,
        trade: p.trade,
        space: p.space,
        name: p.name,
        spec: p.spec ?? undefined,
        unit: p.unit,
        price: p.price,
        ...(cost ? { cost: p.cost } : {}),
      })),
      materials: top(ms, 10).map((m) => ({
        materialId: m.id,
        category: m.category,
        name: m.brand ? `${m.brand} ${m.name}` : m.name,
        spec: m.spec ?? undefined,
        unit: m.unit,
        price: m.price,
        ...(cost && m.cost !== null ? { cost: m.cost } : {}),
      })),
    };
  }
}
