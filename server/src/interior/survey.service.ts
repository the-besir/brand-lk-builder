import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SURVEY_LOW, SURVEY_REVIEW_MIN } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { projectTrades } from './care.service';
import { CompanyService } from './company.service';

const DONE_STATUS = ['COMPLETED', 'AFTER_SERVICE'];

export interface SurveyAnswer {
  score: number;
  trades?: { trade: string; score: number }[];
  good?: string;
  improve?: string;
}

/** 손님 답 정리 (순수 함수): 점수 1~5, 공종은 이 현장 공종만 한 번씩 */
export function cleanAnswer(d: SurveyAnswer, allowed: string[]) {
  const ok = (n: number) => Number.isInteger(n) && n >= 1 && n <= 5;
  if (!ok(d.score)) throw new BadRequestException('별점을 골라 주세요.');
  const seen = new Set<string>();
  const trades = (d.trades ?? []).filter((t) => {
    if (!allowed.includes(t.trade) || seen.has(t.trade) || !ok(t.score))
      return false;
    seen.add(t.trade);
    return true;
  });
  return {
    score: d.score,
    trades,
    good: d.good?.trim().slice(0, 1000) || null,
    improve: d.improve?.trim().slice(0, 1000) || null,
    low: d.score <= SURVEY_LOW,
  };
}

/**
 * 손님 만족도 조사 (메뉴 as). 준공하면 현장마다 하나 열리고, 담당이 문자(survey.link)로 고객 페이지 링크를 보낸다.
 * - 손님은 전체 별점 · 공종별 별점 · 좋았던 점 · 아쉬운 점을 남긴다 (한 번만)
 * - 4점 이상이면 회사 정보의 리뷰 주소로 리뷰 쓰기를 안내하고, 누르면 기록한다
 * - 3점 이하면 대표 · 현장 담당 · A/S 담당에게 바로 알리고, 후속 연락을 마칠 때까지 사후 관리에 남긴다
 */
@Injectable()
export class SurveyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly company: CompanyService,
  ) {}

  /** 준공한 현장에 조사를 연다 (있으면 그대로) */
  async open(u: AuthUser | null, projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        status: true,
        completedOn: true,
        survey: { select: { id: true } },
      },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    if (p.survey) return { created: false, id: p.survey.id };
    if (!p.completedOn && !DONE_STATUS.includes(p.status))
      throw new BadRequestException(
        '준공한 현장에만 만족도 조사를 열 수 있어요.',
      );
    const s = await this.prisma.survey.create({
      data: { projectId, createdBy: u?.id ?? null },
    });
    if (u)
      await this.audit.log({
        actor: u,
        action: 'survey.open',
        target: 'Survey',
        targetId: s.id,
        diff: { projectId },
      });
    return { created: true, id: s.id };
  }

  async list() {
    const rows = await this.prisma.survey.findMany({
      orderBy: [{ followNeeded: 'desc' }, { updatedAt: 'desc' }],
      take: 300,
      include: {
        project: {
          select: {
            id: true,
            name: true,
            completedOn: true,
            manager: { select: { name: true } },
          },
        },
      },
    });
    const sentIds = new Set(
      (
        await this.prisma.message.findMany({
          where: { kind: 'survey.link', refId: { in: rows.map((r) => r.id) } },
          select: { refId: true },
        })
      ).map((m) => m.refId),
    );
    const done = rows.filter((r) => r.status === 'DONE');
    const avg = done.length
      ? Math.round(
          (done.reduce((a, r) => a + (r.score ?? 0), 0) / done.length) * 10,
        ) / 10
      : null;
    // 공종별 평균 (답한 것만)
    const t = new Map<string, { sum: number; n: number }>();
    for (const r of done)
      for (const x of (r.trades as { trade: string; score: number }[] | null) ??
        []) {
        const c = t.get(x.trade) ?? { sum: 0, n: 0 };
        t.set(x.trade, { sum: c.sum + x.score, n: c.n + 1 });
      }
    return {
      stats: {
        total: rows.length,
        answered: done.length,
        avg,
        reviews: rows.filter((r) => r.reviewAt).length,
        follow: rows.filter((r) => r.followNeeded).length,
        trades: [...t.entries()]
          .map(([trade, v]) => ({
            trade,
            avg: Math.round((v.sum / v.n) * 10) / 10,
            n: v.n,
          }))
          .sort((a, b) => a.avg - b.avg),
      },
      rows: rows.map((r) => ({
        id: r.id,
        status: r.status,
        score: r.score,
        trades: (r.trades as { trade: string; score: number }[] | null) ?? [],
        good: r.good,
        improve: r.improve,
        answeredAt: r.answeredAt?.toISOString() ?? null,
        reviewAt: r.reviewAt?.toISOString() ?? null,
        followNeeded: r.followNeeded,
        followAt: r.followAt?.toISOString() ?? null,
        followNote: r.followNote,
        sent: sentIds.has(r.id),
        createdAt: r.createdAt.toISOString(),
        project: {
          id: r.project.id,
          name: r.project.name,
          completedOn:
            r.project.completedOn?.toISOString().slice(0, 10) ?? null,
          manager: r.project.manager?.name ?? null,
        },
      })),
    };
  }

  /** 준공했는데 아직 조사가 없는 현장 (열기 버튼용) */
  async missing() {
    return this.prisma.project.findMany({
      where: {
        survey: null,
        OR: [
          { completedOn: { not: null } },
          { status: { in: ['COMPLETED', 'AFTER_SERVICE'] } },
        ],
      },
      select: { id: true, name: true, completedOn: true },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
  }

  async follow(u: AuthUser, id: string, note: string) {
    const s = await this.prisma.survey.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('만족도 조사를 찾지 못했어요.');
    if (!s.followNeeded)
      throw new BadRequestException('후속 연락할 것이 없어요.');
    await this.prisma.survey.update({
      where: { id },
      data: {
        followNeeded: false,
        followAt: new Date(),
        followBy: u.id,
        followNote: note.trim(),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'survey.follow',
      target: 'Survey',
      targetId: id,
      diff: { note },
    });
    return { ok: true };
  }

  async remove(u: AuthUser, id: string) {
    const s = await this.prisma.survey.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('만족도 조사를 찾지 못했어요.');
    if (s.status !== 'OPEN')
      throw new BadRequestException('손님이 답한 조사는 지울 수 없어요.');
    await this.prisma.survey.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'survey.delete',
      target: 'Survey',
      targetId: id,
      diff: { projectId: s.projectId },
    });
  }

  /* ── 고객 페이지 ── */

  async forShare(projectId: string) {
    const s = await this.prisma.survey.findUnique({ where: { projectId } });
    if (!s) return null;
    const co = await this.company.get();
    const review =
      s.status === 'DONE' &&
      (s.score ?? 0) >= SURVEY_REVIEW_MIN &&
      !!co.reviewUrl;
    return {
      status: s.status as 'OPEN' | 'DONE',
      trades: [...new Set(await projectTrades(this.prisma, projectId))].slice(
        0,
        10,
      ),
      score: s.score,
      low: s.status === 'DONE' && (s.score ?? 5) <= SURVEY_LOW,
      review,
      reviewed: !!s.reviewAt,
    };
  }

  async answer(
    projectId: string,
    d: SurveyAnswer,
    meta: { ip: string | null },
  ) {
    const s = await this.prisma.survey.findUnique({ where: { projectId } });
    if (!s) throw new NotFoundException('만족도 조사를 찾지 못했어요.');
    if (s.status !== 'OPEN')
      throw new BadRequestException('이미 답해 주셨어요. 감사합니다.');
    const a = cleanAnswer(d, [
      ...new Set(await projectTrades(this.prisma, projectId)),
    ]);
    const res = await this.prisma.survey.updateMany({
      where: { id: s.id, status: 'OPEN' },
      data: {
        status: 'DONE',
        score: a.score,
        trades: a.trades,
        good: a.good,
        improve: a.improve,
        answeredAt: new Date(),
        followNeeded: a.low,
      },
    });
    if (!res.count)
      throw new BadRequestException('이미 답해 주셨어요. 감사합니다.');
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, managerId: true },
    });
    const to = await this.people(p?.managerId ?? null, a.low);
    const lines = [
      a.improve && `아쉬운 점: ${a.improve}`,
      a.good && `좋았던 점: ${a.good}`,
      a.trades.filter((t) => t.score <= SURVEY_LOW).length
        ? `낮은 공종: ${a.trades
            .filter((t) => t.score <= SURVEY_LOW)
            .map((t) => `${t.trade} ${t.score}점`)
            .join(' · ')}`
        : null,
    ].filter(Boolean);
    await this.notifications.notifyUsers(to, {
      kind: a.low ? 'survey.low' : 'survey.answer',
      title: `${a.low ? '만족도 낮음' : '만족도 응답'} · ${p?.name ?? ''} ${a.score}점`,
      body: lines.join('\n').slice(0, 300) || undefined,
      link: '/as?tab=survey',
    });
    await this.audit.log({
      actor: null,
      action: 'survey.answer',
      target: 'Survey',
      targetId: s.id,
      diff: { by: 'customer', score: a.score, low: a.low },
      ip: meta.ip ?? undefined,
    });
    return this.forShare(projectId);
  }

  /** 손님이 리뷰 쓰기를 눌렀다: 기록하고 주소를 준다 */
  async review(projectId: string) {
    const s = await this.prisma.survey.findUnique({ where: { projectId } });
    const co = await this.company.get();
    if (
      !s ||
      s.status !== 'DONE' ||
      (s.score ?? 0) < SURVEY_REVIEW_MIN ||
      !co.reviewUrl
    )
      throw new BadRequestException('리뷰 주소가 없어요.');
    if (!s.reviewAt)
      await this.prisma.survey.update({
        where: { id: s.id },
        data: { reviewAt: new Date() },
      });
    return { url: co.reviewUrl };
  }

  /** 알림 받을 사람: 현장 담당 + (낮으면) 대표 · A/S 메뉴 사람 */
  private async people(managerId: string | null, low: boolean) {
    const rows = await this.prisma.user.findMany({
      where: {
        active: true,
        OR: [
          ...(managerId ? [{ id: managerId }] : []),
          ...(low || !managerId
            ? [
                { kind: 'ADMIN' as const },
                {
                  permissions: {
                    some: { menu: 'as', access: { not: 'NONE' as const } },
                  },
                },
              ]
            : []),
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
