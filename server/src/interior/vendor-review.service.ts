import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  TRADES,
  VENDOR_REVIEW_ITEM_KEYS,
  VENDOR_REVIEW_WINDOW_DAYS,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { SaveVendorReviewDto } from './vendor-review.dto';

const DAY = 86_400_000;
const kstToday = () =>
  new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const day = (v: string) => new Date(`${v}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;

export interface ScoreInput {
  /** 업체 목록에서 직접 매긴 별점 (평가가 없을 때 기본) */
  rating: number;
  reviews: { schedule: number; quality: number; manner: number }[];
  /** 입고 확인한 발주 수 · 그중 문제(부족 · 파손 · 다른 물건) 있던 수 */
  received: number;
  issues: number;
  /** 최근 2년 이 업체에 맡긴 A/S (취소 빼고) */
  as: number;
}

/**
 * 업체 점수 (1~5, 소수 한 자리). 투명하게 나눠 보여 줄 수 있게 부분도 돌려준다.
 * - 기본: 평가가 있으면 세 항목 평균의 평균, 없으면 직접 매긴 별점
 * - 입고 문제: 문제 비율 × 2 만큼 뺀다 (최대 1점, 50% 면 1점)
 * - A/S: 한 건에 0.25 점 (최대 1점)
 */
export function vendorScore(d: ScoreInput) {
  const n = d.reviews.length;
  const avg = (k: 'schedule' | 'quality' | 'manner') =>
    n ? r1(d.reviews.reduce((a, r) => a + r[k], 0) / n) : null;
  const items = {
    schedule: avg('schedule'),
    quality: avg('quality'),
    manner: avg('manner'),
  };
  const reviewAvg = n
    ? r1(
        d.reviews.reduce(
          (a, r) => a + (r.schedule + r.quality + r.manner) / 3,
          0,
        ) / n,
      )
    : null;
  const base = reviewAvg ?? d.rating;
  const issuePenalty = d.received
    ? r1(Math.min(1, (d.issues / d.received) * 2))
    : 0;
  const asPenalty = r1(Math.min(1, d.as * 0.25));
  return {
    score: r1(Math.min(5, Math.max(1, base - issuePenalty - asPenalty))),
    basis: n ? ('review' as const) : ('rating' as const),
    /** 빼기 전 점수 (평가 평균 또는 기본 별점) */
    base,
    reviews: n,
    reviewAvg,
    items,
    received: d.received,
    issues: d.issues,
    issuePenalty,
    as: d.as,
    asPenalty,
  };
}
export type VendorScore = ReturnType<typeof vendorScore>;

const hasIssue = (receipt: unknown) => {
  const lines = (receipt as { lines?: { state?: string }[] } | null)?.lines;
  return Array.isArray(lines) && lines.some((l) => l.state && l.state !== 'OK');
};

const lvl = (u: AuthUser, m: string) => u.access[m] ?? 'NONE';
/** 현장(proj) 또는 협력업체(vend) 메뉴 권한 */
const canRead = (u: AuthUser) =>
  lvl(u, 'proj') !== 'NONE' || lvl(u, 'vend') !== 'NONE';
const canWrite = (u: AuthUser) =>
  lvl(u, 'proj') === 'WRITE' || lvl(u, 'vend') === 'WRITE';

/**
 * 협력업체 평가 · 점수표.
 * 공정이 끝나면(완료 표시 또는 끝나는 날 지남) 현장 · 공종 · 업체마다 '평가 기다림'에 오르고, 현장 담당이 세 항목을 매긴다.
 * 점수는 평가 + 입고 문제 + A/S 를 합쳐 업체 목록 · 발주 업체 추천에 쓴다.
 * 매기기 · 보기는 현장(proj) 또는 협력업체(vend) 메뉴 권한으로.
 */
@Injectable()
export class VendorReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** 여러 업체 점수 한 번에 */
  async scores(ids?: string[]) {
    const since = new Date(Date.now() - 730 * DAY);
    const where = ids ? { id: { in: ids } } : {};
    const [vendors, reviews, exps, as] = await Promise.all([
      this.prisma.vendor.findMany({
        where,
        select: { id: true, rating: true },
      }),
      this.prisma.vendorReview.findMany({
        where: ids ? { vendorId: { in: ids } } : {},
        select: {
          vendorId: true,
          schedule: true,
          quality: true,
          manner: true,
        },
      }),
      this.prisma.expense.findMany({
        where: { vendorId: ids ? { in: ids } : { not: null } },
        select: { vendorId: true, receipt: true },
      }),
      this.prisma.asTicket.groupBy({
        by: ['vendorId'],
        where: {
          vendorId: ids ? { in: ids } : { not: null },
          status: { not: 'CANCELED' },
          createdAt: { gte: since },
        },
        _count: { _all: true },
      }),
    ]);
    const out = new Map<string, VendorScore>();
    for (const v of vendors) {
      const ex = exps.filter((e) => e.vendorId === v.id && e.receipt);
      out.set(
        v.id,
        vendorScore({
          rating: v.rating,
          reviews: reviews.filter((r) => r.vendorId === v.id),
          received: ex.length,
          issues: ex.filter((e) => hasIssue(e.receipt)).length,
          as: as.find((a) => a.vendorId === v.id)?._count._all ?? 0,
        }),
      );
    }
    return out;
  }

  /** 평가 기다림: 끝난 지 60일 안의 공정 중 업체가 이어져 있고 아직 평가 없는 것 (현장 · 공종 · 업체마다 하나) */
  async pending(u: AuthUser, projectId?: string) {
    if (!canRead(u))
      throw new ForbiddenException('현장 또는 협력업체 메뉴 권한이 필요해요.');
    const today = kstToday();
    const from = new Date(
      day(today).getTime() - VENDOR_REVIEW_WINDOW_DAYS * DAY,
    );
    const tasks = await this.prisma.scheduleTask.findMany({
      where: {
        vendorId: { not: null },
        endDate: { gte: from },
        OR: [{ done: true }, { endDate: { lt: day(today) } }],
        ...(projectId ? { projectId } : {}),
      },
      select: {
        projectId: true,
        trade: true,
        endDate: true,
        vendorId: true,
        project: { select: { name: true, managerId: true } },
        vendorRef: { select: { name: true, active: true } },
      },
      orderBy: { endDate: 'desc' },
    });
    const done = await this.prisma.vendorReview.findMany({
      where: { projectId: { in: [...new Set(tasks.map((t) => t.projectId))] } },
      select: { vendorId: true, projectId: true, trade: true },
    });
    const key = (v: string, p: string, t: string) => `${v}|${p}|${t}`;
    const seen = new Set(
      done.map((r) => key(r.vendorId, r.projectId, r.trade)),
    );
    const out: {
      vendorId: string;
      vendorName: string;
      projectId: string;
      projectName: string;
      trade: string;
      endDate: string;
      mine: boolean;
    }[] = [];
    for (const t of tasks) {
      const k = key(t.vendorId!, t.projectId, t.trade);
      if (seen.has(k) || !t.vendorRef) continue;
      seen.add(k);
      out.push({
        vendorId: t.vendorId!,
        vendorName: t.vendorRef.name,
        projectId: t.projectId,
        projectName: t.project.name,
        trade: t.trade,
        endDate: ymd(t.endDate),
        mine: t.project.managerId === u.id,
      });
    }
    return out;
  }

  async list(u: AuthUser, q: { projectId?: string; vendorId?: string }) {
    if (!canRead(u))
      throw new ForbiddenException('현장 또는 협력업체 메뉴 권한이 필요해요.');
    if (!q.projectId && !q.vendorId)
      throw new BadRequestException('현장이나 업체를 골라 주세요.');
    const rows = await this.prisma.vendorReview.findMany({
      where: {
        ...(q.projectId ? { projectId: q.projectId } : {}),
        ...(q.vendorId ? { vendorId: q.vendorId } : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      include: {
        vendor: { select: { name: true } },
        project: { select: { name: true } },
      },
    });
    const users = await this.prisma.user.findMany({
      where: {
        id: { in: rows.map((r) => r.by).filter((x): x is string => !!x) },
      },
      select: { id: true, name: true },
    });
    return rows.map(({ vendor, project, ...r }) => ({
      ...r,
      vendorName: vendor.name,
      projectName: project.name,
      byName: users.find((x) => x.id === r.by)?.name ?? null,
    }));
  }

  /** 매기기 (같은 현장 · 공종 · 업체면 고친다) */
  async save(u: AuthUser, d: SaveVendorReviewDto) {
    if (!canWrite(u))
      throw new ForbiddenException('현장 또는 협력업체 쓰기 권한이 필요해요.');
    if (!(TRADES as readonly string[]).includes(d.trade))
      throw new BadRequestException('공종을 골라 주세요.');
    for (const k of VENDOR_REVIEW_ITEM_KEYS)
      if (!Number.isInteger(d[k]) || d[k] < 1 || d[k] > 5)
        throw new BadRequestException('항목마다 1~5점을 골라 주세요.');
    const [v, p] = await Promise.all([
      this.prisma.vendor.findUnique({
        where: { id: d.vendorId },
        select: { id: true },
      }),
      this.prisma.project.findUnique({
        where: { id: d.projectId },
        select: { id: true },
      }),
    ]);
    if (!v) throw new NotFoundException('협력업체를 찾지 못했어요.');
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const worked =
      (await this.prisma.scheduleTask.count({
        where: { projectId: d.projectId, vendorId: d.vendorId, trade: d.trade },
      })) +
      (await this.prisma.expense.count({
        where: { projectId: d.projectId, vendorId: d.vendorId, trade: d.trade },
      }));
    if (!worked)
      throw new BadRequestException(
        '이 현장 공정표 · 발주에 이 업체 · 공종이 없어요.',
      );
    const data = {
      schedule: d.schedule,
      quality: d.quality,
      manner: d.manner,
      note: d.note?.trim() || null,
      by: u.id,
    };
    const r = await this.prisma.vendorReview.upsert({
      where: {
        vendorId_projectId_trade: {
          vendorId: d.vendorId,
          projectId: d.projectId,
          trade: d.trade,
        },
      },
      create: {
        vendorId: d.vendorId,
        projectId: d.projectId,
        trade: d.trade,
        ...data,
      },
      update: data,
    });
    await this.audit.log({
      actor: u,
      action: 'vendor.review',
      target: 'VendorReview',
      targetId: r.id,
      diff: {
        vendorId: d.vendorId,
        projectId: d.projectId,
        trade: d.trade,
        schedule: d.schedule,
        quality: d.quality,
        manner: d.manner,
      },
    });
    return r;
  }

  /** 지우기: 매긴 사람 또는 협력업체 쓰기 권한 */
  async remove(u: AuthUser, id: string) {
    const r = await this.prisma.vendorReview.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('평가를 찾지 못했어요.');
    if (r.by !== u.id && lvl(u, 'vend') !== 'WRITE')
      throw new ForbiddenException(
        '매긴 사람이나 협력업체 담당만 지울 수 있어요.',
      );
    await this.prisma.vendorReview.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'vendor.review.remove',
      target: 'VendorReview',
      targetId: id,
    });
    return { ok: true };
  }
}
