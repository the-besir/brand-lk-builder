import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  dealEstimateState,
  estimateExtra,
  estimateTotals,
  type DealEstimateState,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { EstimatesService } from '../../interior/estimates.service';
import { PrismaService } from '../../prisma/prisma.service';
import { day, iso, kstToday, WorkLib } from '../work-lib';
import type { QuoteStateDto } from './deal.dto';

type EstRow = Prisma.EstimateGetPayload<{ include: { items: true } }>;

/** 견적 한 버전의 합계 (부가세 포함). 단수 조정 · 부가세 포함 단가를 따른다 */
export function quoteTotal(e: {
  discountPct: number;
  externalRef: unknown;
  items: { qty: number; price: number }[];
}) {
  const x = estimateExtra(e.externalRef);
  return estimateTotals(
    e.items.map((i) => ({ qty: i.qty, price: i.price })),
    e.discountPct,
    { vatIn: x.vatIn, cut: x.cut },
  );
}

/** externalRef.extra 의 값만 바꾼다 (다른 키는 그대로) */
export function withExtra(ref: unknown, patch: Record<string, unknown>) {
  const base = (ref && typeof ref === 'object' ? ref : {}) as Record<
    string,
    unknown
  >;
  const extra = { ...estimateExtra(ref), ...patch } as Record<string, unknown>;
  for (const k of Object.keys(extra))
    if (extra[k] === undefined) delete extra[k];
  return { ...base, extra } as Prisma.InputJsonValue;
}

/**
 * 프로젝트 > 거래 > 견적 (메뉴 studio). 현장의 문의(Lead)에 달린 견적 버전들을 차수로 보여 주고,
 * 상태(작성 중 · 발송됨 · 수주 확정 · 대체됨) · 차수 이름을 바꾼다. 견적 줄 저장은 기존 estimates API 그대로.
 */
@Injectable()
export class DealQuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly estimates: EstimatesService,
    private readonly lib: WorkLib,
  ) {}

  private async head(projectId: string) {
    await this.lib.project(projectId);
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        leadId: true,
        estimateId: true,
        contractAmount: true,
        contractDate: true,
        customerName: true,
        address: true,
        areaPyeong: true,
        source: true,
        consultQuote: true,
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    return p;
  }

  /** 합의한 변경 공사 합계 (VAT 포함) */
  private async changes(projectId: string) {
    const a = await this.prisma.changeOrder.aggregate({
      where: { projectId, status: 'APPROVED' },
      _sum: { total: true },
    });
    return a._sum.total ?? 0;
  }

  async quotes(projectId: string) {
    const p = await this.head(projectId);
    const rows: EstRow[] = p.leadId
      ? await this.prisma.estimate.findMany({
          where: { leadId: p.leadId },
          include: { items: { orderBy: { sort: 'asc' } } },
          orderBy: { version: 'desc' },
        })
      : [];
    const names = await this.lib.names(rows.map((r) => r.by));
    return {
      leadId: p.leadId,
      contractEstimateId: p.estimateId,
      contractAmount: p.contractAmount,
      changes: await this.changes(projectId),
      quotes: rows.map((e) => ({
        id: e.id,
        no: e.no,
        version: e.version,
        label: estimateExtra(e.externalRef).label ?? null,
        title: e.title,
        date: iso(e.date),
        state: dealEstimateState(e),
        byName: e.by ? (names[e.by] ?? null) : null,
        total: quoteTotal(e).total,
        items: e.items.map((i) => ({
          id: i.id,
          space: i.space,
          trade: i.trade,
          name: i.name,
          spec: i.spec,
          unit: i.unit,
          qty: i.qty,
          price: i.price,
        })),
      })),
    };
  }

  /** 현장에 문의가 없으면 현장 이름으로 문의를 만들어 잇는다 (견적은 문의에 달린다) */
  private async ensureLead(
    u: AuthUser,
    p: Awaited<ReturnType<DealQuoteService['head']>>,
  ) {
    if (p.leadId) return p.leadId;
    const l = await this.prisma.lead.create({
      data: {
        name: (p.customerName || p.name).slice(0, 40),
        address: p.address,
        areaPyeong: p.areaPyeong,
        source: p.source || '기타',
        status: 'CONTRACTED',
        managerId: u.id,
        receivedAt: day(kstToday()),
        memo: '현장에서 견적을 쓰려고 만든 문의',
      },
    });
    await this.prisma.project.update({
      where: { id: p.id },
      data: { leadId: l.id },
    });
    await this.audit.log({
      actor: u,
      action: 'deal.lead.link',
      target: 'Project',
      targetId: p.id,
      diff: { leadId: l.id },
    });
    return l.id;
  }

  /** 새 차수 (copyFrom 이 있으면 그 차수를 복사) */
  async create(u: AuthUser, projectId: string, copyFrom?: string) {
    const p = await this.head(projectId);
    const leadId = await this.ensureLead(u, p);
    return this.estimates.create(u, { leadId, copyFrom });
  }

  private async mine(projectId: string, id: string) {
    const p = await this.head(projectId);
    const e = p.leadId
      ? await this.prisma.estimate.findFirst({
          where: { id, leadId: p.leadId },
          include: { items: true },
        })
      : null;
    if (!e) throw new NotFoundException('이 현장의 견적이 아니에요.');
    return { p, e };
  }

  async setLabel(u: AuthUser, projectId: string, id: string, label: string) {
    const { e } = await this.mine(projectId, id);
    await this.prisma.estimate.update({
      where: { id },
      data: {
        externalRef: withExtra(e.externalRef, {
          label: label.trim() || undefined,
        }),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'deal.quote.label',
      target: 'Estimate',
      targetId: id,
      diff: { projectId, label },
    });
    return this.quotes(projectId);
  }

  /**
   * 상태 바꾸기.
   * - 수주 확정: 이 차수를 계약 견적으로 잇고, 전에 확정한 차수는 '대체됨'(발송 상태)으로 내린다. applyAmount 면 계약 금액 = 견적 합계 + 합의한 변경 공사
   * - 대체됨: 확정된 차수는 바로 대체로 못 바꾼다(다른 차수를 확정하면 저절로 바뀐다)
   * - 작성 중 · 발송됨: 확정했던 차수를 되돌리면 현장의 계약 견적 연결을 끊는다
   */
  async setState(u: AuthUser, projectId: string, id: string, d: QuoteStateDto) {
    const { p, e } = await this.mine(projectId, id);
    const from: DealEstimateState = dealEstimateState(e);
    if (from === d.state && !d.applyAmount) return this.quotes(projectId);
    if (d.state === 'REPLACED' && e.status === 'CONTRACTED')
      throw new BadRequestException(
        '수주 확정한 차수예요. 다른 차수를 수주 확정하면 저절로 대체돼요.',
      );
    const total = quoteTotal(e).total;
    const changes = d.applyAmount ? await this.changes(projectId) : 0;
    await this.prisma.$transaction(async (tx) => {
      if (d.state === 'CONTRACTED') {
        const olds = await tx.estimate.findMany({
          where: { leadId: e.leadId, status: 'CONTRACTED', id: { not: id } },
          select: { id: true, externalRef: true },
        });
        for (const o of olds)
          await tx.estimate.update({
            where: { id: o.id },
            data: {
              status: 'SENT',
              externalRef: withExtra(o.externalRef, { replaced: true }),
            },
          });
        await tx.estimate.update({
          where: { id },
          data: {
            status: 'CONTRACTED',
            externalRef: withExtra(e.externalRef, { replaced: undefined }),
          },
        });
        await tx.project.update({
          where: { id: projectId },
          data: {
            estimateId: id,
            ...(d.applyAmount ? { contractAmount: total + changes } : {}),
            ...(!p.contractDate ? { contractDate: day(kstToday()) } : {}),
          },
        });
      } else {
        await tx.estimate.update({
          where: { id },
          data: {
            status: d.state === 'REPLACED' ? e.status : d.state,
            externalRef: withExtra(e.externalRef, {
              replaced: d.state === 'REPLACED' ? true : undefined,
            }),
          },
        });
        if (p.estimateId === id && e.status === 'CONTRACTED')
          await tx.project.update({
            where: { id: projectId },
            data: { estimateId: null },
          });
      }
    });
    await this.audit.log({
      actor: u,
      action: 'deal.quote.state',
      target: 'Project',
      targetId: projectId,
      diff: {
        estimateId: id,
        from,
        to: d.state,
        ...(d.applyAmount
          ? { contractAmount: { from: p.contractAmount, to: total + changes } }
          : {}),
      },
    });
    return this.quotes(projectId);
  }

  /** 지난 견적 찾기 (다른 현장 · 문의 포함). 확정 · 발송한 것만, 줄이 있는 것만 */
  async past(projectId: string, q?: string) {
    await this.head(projectId);
    const s = q?.trim();
    const rows = await this.prisma.estimate.findMany({
      where: {
        status: { in: ['CONTRACTED', 'SENT'] },
        items: { some: {} },
        ...(s
          ? {
              OR: [
                { title: { contains: s, mode: 'insensitive' } },
                { no: { contains: s, mode: 'insensitive' } },
                { lead: { name: { contains: s, mode: 'insensitive' } } },
                { lead: { siteName: { contains: s, mode: 'insensitive' } } },
                { lead: { address: { contains: s, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        items: { select: { qty: true, price: true } },
        lead: { select: { areaPyeong: true } },
      },
      orderBy: [{ no: 'desc' }],
      take: 30,
    });
    return rows.map((e) => ({
      id: e.id,
      no: e.no,
      version: e.version,
      title: e.title,
      date: iso(e.date),
      state: dealEstimateState(e),
      total: quoteTotal(e).total,
      areaPyeong: e.lead.areaPyeong,
      pyeong: e.lead.areaPyeong,
      count: e.items.length,
    }));
  }

  /**
   * 견적 가이드: 이번 현장 견적상담 메모(Project.consultQuote.memos) + 지난 현장 정산 공정 메모.
   * 정산 공정 메모(SpendSettleNote, 다른 현장 것)는 원가 열람 권한이 있을 때만
   */
  async guide(u: AuthUser, projectId: string) {
    const p = await this.head(projectId);
    const notes = u.canSeeCost
      ? await this.prisma.spendSettleNote.findMany({
          where: { projectId: { not: projectId }, text: { not: null } },
          orderBy: { at: 'desc' },
          take: 200,
        })
      : [];
    const projects = notes.length
      ? await this.prisma.project.findMany({
          where: { id: { in: [...new Set(notes.map((n) => n.projectId))] } },
          select: { id: true, name: true },
        })
      : [];
    const pname = new Map(projects.map((x) => [x.id, x.name]));
    const past = notes.map((n) => ({
      trade: n.trade,
      project: pname.get(n.projectId) ?? '',
      text: n.text ?? '',
      tags: n.tags,
      at: n.at.toISOString(),
    }));
    const q = (p.consultQuote ?? {}) as {
      memos?: {
        id: string;
        trade: string | null;
        text: string;
        at: string;
        by: string;
      }[];
    };
    return {
      consult: (q.memos ?? []).map((m) => ({
        id: m.id,
        trade: m.trade ?? null,
        text: m.text,
        at: m.at,
        by: m.by,
      })),
      past,
      pastHidden: !u.canSeeCost,
    };
  }
}
