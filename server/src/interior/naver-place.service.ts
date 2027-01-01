import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { JobStatus, Prisma, SnsComment } from '@prisma/client';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { decryptField } from '../common/crypto';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';

/** 연결 화면에 넣은 네이버 플레이스 주소들 */
const PLACES_KEY = 'naver.places';
/** 개발사 계정이 관리하는 업체 목록 (맥미니 naver.bizes 결과) */
const BIZES_KEY = 'naver.bizes';
/** 늘 개발사 계정 하나 (안성깍두기와 같다) */
const PROFILE = 'naver/hq';
const KST = 9 * 3_600_000;
/** 방문자 리뷰는 1시간마다, 한국 시각 07~23시 */
const REVIEW_EVERY_MS = 60 * 60_000;
const REVIEW_HOURS = [7, 23] as const;
/** 처음 가져올 때와 평소에 이보다 오래된 리뷰는 넣지 않는다 (답할 것에 옛 리뷰가 쌓이지 않게) */
const REVIEW_MAX_DAYS = 30;
const OPEN = ['QUEUED', 'LEASED', 'RUNNING'] as JobStatus[];

export type NaverPlace = { placeId: string; url: string; name: string | null };
type Biz = { placeId: string; bizId: string; name: string };

/** 네이버 지도 · 플레이스 주소에서 플레이스 아이디 (없으면 null) */
export function placeIdFrom(url: string): string | null {
  const t = url.trim();
  if (/^\d{5,}$/.test(t)) return t;
  const m =
    /\/(\d{5,})(?=[/?#]|$)/.exec(t) ?? /[?&](?:id|placeId)=(\d{5,})/i.exec(t);
  return m?.[1] ?? null;
}

const dayOf = (s: unknown) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s)
    ? new Date(`${s.slice(0, 10)}T00:00:00+09:00`)
    : null;

/**
 * 네이버 플레이스 (2027-01-01, 안성깍두기와 같은 방식).
 * - 개발사 네이버 계정 하나만 연결 화면에 넣고(맥미니 로그인), 플레이스는 주소(아이디)로 구분한다.
 *   그 계정이 스마트플레이스에서 가져올 수 있는 플레이스면 '연동됨'
 * - 방문자 리뷰는 맥미니가 1시간마다 읽어 인스타 · 스레드 댓글과 같은 곳(SnsComment, channel nv)에 넣는다.
 *   AI 초안 · 자동 답글 · 넘기기는 댓글과 같고, 답글 등록만 맥미니(naver.review-reply)가 한다
 */
@Injectable()
export class NaverPlaceService {
  private readonly logger = new Logger(NaverPlaceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
  ) {}

  private account() {
    return this.prisma.externalAccount.findUnique({
      where: { kind_scope: { kind: 'naver_place', scope: 'company' } },
    });
  }

  async places(): Promise<NaverPlace[]> {
    const s = await this.prisma.setting.findUnique({
      where: { key: PLACES_KEY },
    });
    return Array.isArray(s?.value) ? (s.value as NaverPlace[]) : [];
  }

  private async bizes() {
    const s = await this.prisma.setting.findUnique({
      where: { key: BIZES_KEY },
    });
    return (s?.value ?? null) as { at: string; bizes: Biz[] } | null;
  }

  /** 연결 화면: 플레이스마다 연동됨 · 안 됨 · 확인 전 */
  async status() {
    const [acc, places, b, last] = await Promise.all([
      this.account(),
      this.places(),
      this.bizes(),
      this.prisma.job.findFirst({
        where: { kind: { in: ['naver.bizes', 'naver.login'] } },
        orderBy: { createdAt: 'desc' },
        select: { kind: true, status: true, error: true, finishedAt: true },
      }),
    ]);
    const by = new Map((b?.bizes ?? []).map((x) => [x.placeId, x]));
    return {
      account: acc?.secret
        ? {
            username: acc.username,
            status: acc.status,
            message: acc.message,
            checkedAt: acc.checkedAt?.toISOString() ?? null,
          }
        : null,
      checkedAt: b?.at ?? null,
      bizes: b?.bizes ?? [],
      last,
      places: places.map((p) => ({
        ...p,
        name: p.name ?? by.get(p.placeId)?.name ?? null,
        linked: b ? by.has(p.placeId) : null,
      })),
    };
  }

  /** 플레이스 주소 넣기 · 빼기 (주소 목록을 통째로) */
  async setPlaces(u: AuthUser, urls: string[]) {
    const old = await this.places();
    const out: NaverPlace[] = [];
    for (const raw of urls) {
      const url = raw.trim();
      if (!url) continue;
      const placeId = placeIdFrom(url);
      if (!placeId)
        throw new BadRequestException(
          `플레이스 아이디를 찾지 못했어요: ${url.slice(0, 80)}`,
        );
      if (out.some((x) => x.placeId === placeId)) continue;
      out.push({
        placeId,
        url: url.slice(0, 300),
        name: old.find((x) => x.placeId === placeId)?.name ?? null,
      });
    }
    await this.prisma.setting.upsert({
      where: { key: PLACES_KEY },
      create: { key: PLACES_KEY, value: out, updatedBy: u.id },
      update: { value: out, updatedBy: u.id },
    });
    await this.audit.log({
      actor: u,
      action: 'naver.places',
      target: 'Setting',
      targetId: PLACES_KEY,
      diff: { places: out.map((x) => x.placeId) },
    });
    // 새로 넣은 플레이스는 리뷰를 바로 한 번
    for (const p of out.filter(
      (x) => !old.some((o) => o.placeId === x.placeId),
    ))
      await this.enqueueReviews(p, `now:${Date.now()}`);
    return this.status();
  }

  private async open(kind: string) {
    return this.prisma.job.findFirst({
      where: { kind, status: { in: OPEN } },
    });
  }

  /** 맥미니 로그인 (아이디 · 비밀번호는 수집기가 가져갈 때만 붙인다: withLogin) */
  async login() {
    const cur = await this.open('naver.login');
    if (cur) return { jobId: cur.id };
    const j = await this.jobs.enqueue(
      'naver.login',
      { scope: 'hq', profile: PROFILE },
      { maxAttempts: 1, priority: 0 },
    );
    return { jobId: j.id };
  }

  /** 플레이스 연동 확인: 개발사 계정이 가져올 수 있는 플레이스 목록 */
  async checkBizes() {
    const cur = await this.open('naver.bizes');
    if (cur) return { jobId: cur.id };
    const j = await this.jobs.enqueue(
      'naver.bizes',
      { scope: 'hq', profile: PROFILE },
      { maxAttempts: 1, priority: 0 },
    );
    return { jobId: j.id };
  }

  async job(id: string) {
    const j = await this.prisma.job.findUnique({ where: { id } });
    if (!j || !j.kind.startsWith('naver.'))
      throw new BadRequestException('작업을 찾지 못했어요.');
    return { status: j.status, error: j.error, result: j.result };
  }

  private enqueueReviews(p: NaverPlace, slot: string) {
    const since = new Date(Date.now() + KST - REVIEW_MAX_DAYS * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return this.jobs.enqueue(
      'naver.reviews',
      // category place: 인테리어 업체는 식당 주소(/restaurant)가 아니라서
      { placeId: p.placeId, category: 'place', since },
      { dedupeKey: `naver.reviews:${p.placeId}:${slot}`, maxAttempts: 2 },
    );
  }

  /** 루틴 시계(1분마다): 1시간 칸마다 플레이스별 리뷰 읽기. 맥미니가 못 가져간 일이 있으면 더 쌓지 않는다 */
  async tick(now = new Date()) {
    if (!process.env.COLLECTOR_TOKEN) return 0;
    const h = new Date(now.getTime() + KST).getUTCHours();
    if (h < REVIEW_HOURS[0] || h >= REVIEW_HOURS[1]) return 0;
    const places = await this.places();
    if (!places.length) return 0;
    if (await this.open('naver.reviews')) return 0;
    const slot = String(Math.floor(now.getTime() / REVIEW_EVERY_MS));
    for (const p of places) await this.enqueueReviews(p, slot);
    return places.length;
  }

  /** 댓글 화면 '가져오기': 지금 한 번 */
  async reviewsNow() {
    if (!process.env.COLLECTOR_TOKEN) return 0;
    const places = await this.places();
    if (await this.open('naver.reviews')) return 0;
    for (const p of places) await this.enqueueReviews(p, `now:${Date.now()}`);
    return places.length;
  }

  /** 답글 올리기를 맥미니에 맡긴다 (바로 · 자동 답글 모두) */
  async enqueueReply(c: SnsComment, body: string) {
    const rid = c.externalId.replace(/^nv:/, '');
    return this.jobs.enqueue(
      'naver.review-reply',
      {
        commentId: c.id,
        reviewId: rid,
        placeId: c.postExternalId,
        profile: PROFILE,
        body,
        original: c.body,
        author: c.author,
      },
      {
        dedupeKey: `naver.review-reply:${c.id}:${Date.now()}`,
        maxAttempts: 1,
        priority: 0,
      },
    );
  }

  /** 수집기가 가져갈 때: 로그인 작업에만 아이디 · 비밀번호를 이번 응답에만 붙인다 */
  async withLogin(params: Prisma.JsonValue) {
    const base =
      params && typeof params === 'object' && !Array.isArray(params)
        ? params
        : {};
    const row = await this.account();
    if (!row?.secret) return base;
    try {
      const c = JSON.parse(decryptField(row.secret) ?? '{}') as {
        u?: string;
        p?: string;
      };
      return c.u && c.p ? { ...base, username: c.u, password: c.p } : base;
    } catch {
      this.logger.warn('네이버 로그인 정보를 풀지 못했어요');
      return base;
    }
  }

  private async mark(status: string, message: string) {
    await this.prisma.externalAccount.updateMany({
      where: { kind: 'naver_place', scope: 'company' },
      data: { status, message: message.slice(0, 200), checkedAt: new Date() },
    });
  }

  /** 수집기 완료 */
  async done(
    kind: string,
    p: Record<string, unknown>,
    r: Record<string, unknown>,
  ) {
    if (kind === 'naver.login') {
      await this.mark('connected', '맥미니 로그인됨');
      await this.checkBizes();
      return;
    }
    if (kind === 'naver.bizes') {
      const bizes = (Array.isArray(r.bizes) ? r.bizes : [])
        .map((b) => b as Record<string, unknown>)
        .map((b) => ({
          placeId: typeof b.placeId === 'string' ? b.placeId : '',
          bizId: typeof b.bizId === 'string' ? b.bizId : '',
          name: typeof b.name === 'string' ? b.name.slice(0, 80) : '',
        }))
        .filter((b) => b.bizId)
        .slice(0, 500);
      const value = { at: new Date().toISOString(), bizes };
      await this.prisma.setting.upsert({
        where: { key: BIZES_KEY },
        create: { key: BIZES_KEY, value },
        update: { value },
      });
      await this.mark(
        'connected',
        `맥미니 로그인됨 · 플레이스 ${bizes.length}곳 가져올 수 있음`,
      );
      return;
    }
    if (kind === 'naver.reviews') {
      await this.saveReviews(typeof p.placeId === 'string' ? p.placeId : '', r);
      return;
    }
    if (kind === 'naver.review-reply' && typeof p.commentId === 'string') {
      const existing =
        typeof r.existing === 'string' && r.existing.trim()
          ? r.existing.trim()
          : null;
      await this.prisma.snsComment.update({
        where: { id: p.commentId },
        data: {
          replyStatus: 'posted',
          replyAt:
            typeof r.postedAt === 'string' ? new Date(r.postedAt) : new Date(),
          replyError: null,
          ...(existing ? { replyBody: existing } : {}),
        },
      });
    }
  }

  /** 수집기 실패 */
  async fail(
    kind: string,
    p: Record<string, unknown>,
    error: string,
    needsLogin: boolean,
  ) {
    if (kind === 'naver.login') await this.mark('login_failed', error);
    else if (needsLogin)
      await this.mark(
        'expired',
        '맥미니 로그인이 풀렸어요. 다시 연결해 주세요',
      );
    if (kind === 'naver.review-reply' && typeof p.commentId === 'string')
      await this.prisma.snsComment.update({
        where: { id: p.commentId },
        data: { replyStatus: 'failed', replyError: error.slice(0, 300) },
      });
  }

  /** 방문자 리뷰 → 댓글(nv). 이미 있으면 네이버에 달린 답글만 맞춘다 */
  private async saveReviews(placeId: string, r: Record<string, unknown>) {
    if (!placeId) return 0;
    const places = await this.places();
    const place = places.find((x) => x.placeId === placeId);
    const name =
      place?.name ??
      (await this.bizes())?.bizes.find((b) => b.placeId === placeId)?.name ??
      '네이버 플레이스';
    const cut = Date.now() - REVIEW_MAX_DAYS * 86_400_000;
    const L = (Array.isArray(r.reviews) ? r.reviews : [])
      .map((x) => x as Record<string, unknown>)
      .filter((x) => typeof x.externalId === 'string' && x.externalId);
    let fresh = 0;
    for (const x of L) {
      const ext = `nv:${String(x.externalId)}`;
      const reply =
        typeof x.reply === 'string' && x.reply.trim() ? x.reply.trim() : null;
      const replyAt =
        typeof x.replyAt === 'string' ? new Date(x.replyAt) : null;
      const cur = await this.prisma.snsComment.findUnique({
        where: { externalId: ext },
        select: { id: true, replyStatus: true },
      });
      if (cur) {
        if (reply && cur.replyStatus !== 'posted')
          await this.prisma.snsComment.update({
            where: { id: cur.id },
            data: {
              replyStatus: 'posted',
              replyBody: reply,
              replyAt: replyAt ?? new Date(),
              replyError: null,
              replyBy: 'naver',
            },
          });
        continue;
      }
      const written = dayOf(x.writtenAt) ?? new Date();
      if (written.getTime() < cut) continue;
      const body = typeof x.body === 'string' ? x.body.slice(0, 2000) : '';
      const tags = Array.isArray(x.visitTags)
        ? (x.visitTags as unknown[]).filter((t) => typeof t === 'string')
        : [];
      await this.prisma.snsComment.create({
        data: {
          channel: 'nv',
          externalId: ext,
          author: typeof x.author === 'string' ? x.author : null,
          // 글 없이 키워드만 남긴 리뷰도 있어서 키워드로 채운다
          body:
            body || (tags.length ? `(키워드) ${tags.join(', ')}` : '(글 없음)'),
          writtenAt: written,
          postExternalId: placeId,
          postCaption: name,
          postUrl: `https://m.place.naver.com/place/${placeId}/review/visitor`,
          ...(reply
            ? {
                replyStatus: 'posted',
                replyBody: reply,
                replyAt: replyAt ?? written,
                replyBy: 'naver',
              }
            : {}),
        },
      });
      fresh++;
    }
    return fresh;
  }
}
