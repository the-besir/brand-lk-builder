import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  COLLECTOR_KINDS,
  EXTERNAL_ACCOUNTS,
  type CollectorKind,
  type ExternalAccountKind,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const SEEN = 'agent.lastSeen';
const INFO = 'agent.info';
const ALERTED = 'agent.alertedAt';
const PLACE = 'naver.placeId';
const HB_MSG = '맥미니 로그인 프로필';
/** 수집기가 맡은 일은 10분 안에 끝내거나 다시 대기열로 (규격 v1) */
const COLLECTOR_LEASE_MS = 10 * 60_000;
const OFFLINE_MS = 60 * 60_000;
const KST = 9 * 3_600_000;
const kstDate = (d = new Date()) =>
  new Date(d.getTime() + KST).toISOString().slice(0, 10);

/** 수집기 프로필 폴더 첫 이름 → 연결 화면의 계정 */
const PROFILE_KIND: Record<string, ExternalAccountKind> = {
  naver: 'naver_place',
  naver_place: 'naver_place',
  talktalk: 'naver_talktalk',
  naver_talktalk: 'naver_talktalk',
  kakao: 'kakao_channel',
  kakao_channel: 'kakao_channel',
  ohou: 'ohou',
  suplex: 'suplex',
  otondo: 'otondo',
};
const MAC_KINDS = EXTERNAL_ACCOUNTS.filter((a) => a.at === 'macmini').map(
  (a) => a.kind,
) as ExternalAccountKind[];

/** 플레이스 번호 또는 주소에서 번호만: map.naver.com/p/entry/place/123 · m.place.naver.com/restaurant/123 · 123 */
export function placeIdOf(v: string) {
  const t = v.trim();
  if (!t) return null;
  if (/^\d{5,15}$/.test(t)) return t;
  const m =
    /(?:place|restaurant|hospital|hairshop|accommodation)\/(\d{5,15})/.exec(t);
  return m ? m[1] : undefined;
}

/**
 * 맥미니 수집기 창구 (the-besir-collector 규격 v1, COLLECTOR_TOKEN) + 네이버 플레이스 기록.
 * - 살아 있음: 마지막 연락 시각 · 로그인 프로필을 남기고, 프로필로 연결 화면의 맥미니 계정 상태를 맞춘다(비밀번호는 서버에 없다)
 * - 1시간 넘게 연락이 없으면 대표에게 한 번 알린다 (루틴 시계가 watch 를 부른다)
 * - naver.place-stats 결과는 PlaceStat 에 날짜별로
 */
@Injectable()
export class CollectorService {
  private readonly logger = new Logger(CollectorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private setSetting(key: string, value: Prisma.InputJsonValue) {
    return this.prisma.setting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }

  private async touch() {
    await this.setSetting(SEEN, new Date().toISOString());
    await this.prisma.setting.deleteMany({ where: { key: ALERTED } });
  }

  async heartbeat(worker: string, version?: string, profiles: string[] = []) {
    const now = new Date();
    await this.touch();
    await this.setSetting(INFO, {
      worker,
      version: version ?? null,
      profiles,
      at: now.toISOString(),
    });
    const seen = new Map<ExternalAccountKind, string>();
    for (const p of profiles) {
      const k = PROFILE_KIND[p.split('/')[0]];
      if (k && !seen.has(k)) seen.set(k, p);
    }
    const rows = await this.prisma.externalAccount.findMany({
      where: { scope: 'company', kind: { in: MAC_KINDS } },
    });
    for (const kind of MAC_KINDS) {
      const row = rows.find((r) => r.kind === kind);
      const p = seen.get(kind);
      if (p) {
        await this.prisma.externalAccount.upsert({
          where: { kind_scope: { kind, scope: 'company' } },
          create: {
            kind,
            scope: 'company',
            status: 'connected',
            message: `${HB_MSG} ${p}`,
            checkedAt: now,
          },
          update: {
            status: 'connected',
            message: `${HB_MSG} ${p}`,
            checkedAt: now,
          },
        });
      } else if (
        row?.status === 'connected' &&
        row.message?.startsWith(HB_MSG)
      ) {
        await this.prisma.externalAccount.update({
          where: { id: row.id },
          data: {
            status: 'expired',
            message: '맥미니 로그인이 풀렸어요 (프로필이 없어요)',
            checkedAt: now,
          },
        });
      }
    }
    return { ok: true, kinds: COLLECTOR_KINDS };
  }

  async lease(worker: string, kinds: string[], max: number) {
    const allowed = kinds.filter((k): k is CollectorKind =>
      (COLLECTOR_KINDS as readonly string[]).includes(k),
    );
    await this.touch();
    const out: {
      id: string;
      kind: string;
      params: Prisma.JsonValue;
      attempts: number;
    }[] = [];
    for (let i = 0; i < max && allowed.length; i++) {
      const job = await this.jobs.lease(`collector:${worker}`, allowed);
      if (!job) break;
      await this.prisma.job.update({
        where: { id: job.id },
        data: { leaseUntil: new Date(Date.now() + COLLECTOR_LEASE_MS) },
      });
      out.push({
        id: job.id,
        kind: job.kind,
        params: job.params,
        attempts: job.attempts,
      });
    }
    return out;
  }

  private async mine(worker: string, id: string) {
    return this.prisma.job.findFirst({
      where: {
        id,
        worker: `collector:${worker}`,
        status: { in: ['LEASED', 'RUNNING'] },
      },
    });
  }

  async done(worker: string, id: string, result: Record<string, unknown>) {
    const job = await this.mine(worker, id);
    if (!job)
      return {
        ok: false,
        message:
          '맡은 작업이 아니에요 (시간이 지나 다시 대기열로 갔을 수 있어요).',
      };
    await this.jobs.complete(
      `collector:${worker}`,
      id,
      result as Prisma.InputJsonValue,
    );
    if (job.kind === 'naver.place-stats') await this.savePlace(result);
    return { ok: true };
  }

  async fail(
    worker: string,
    id: string,
    error: string,
    retry = true,
    needsLogin = false,
  ) {
    const job = await this.mine(worker, id);
    if (!job) return { ok: false };
    await this.jobs.fail(
      `collector:${worker}`,
      id,
      error.slice(0, 1000),
      retry && !needsLogin,
    );
    if (needsLogin)
      await this.notifications.notifyAdmins({
        kind: 'collector.login',
        title: '맥미니 로그인이 필요해요',
        body: `${job.kind}: ${error.slice(0, 150)}`,
        link: '/conn',
      });
    return { ok: true };
  }

  /** 숫자를 못 읽은 칸은 null 그대로 */
  private async savePlace(r: Record<string, unknown>) {
    const num = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;
    const int = (v: unknown) => {
      const n = num(v);
      return n == null ? null : Math.round(n);
    };
    const data = {
      visitorReviews: int(r.visitorReviews),
      blogReviews: int(r.blogReviews),
      rating: num(r.rating),
    };
    const date = new Date(`${kstDate()}T00:00:00Z`);
    await this.prisma.placeStat.upsert({
      where: { date },
      create: { date, ...data },
      update: data,
    });
  }

  /** 1시간 넘게 연락이 없으면 대표에게 한 번 (다시 연락이 오면 풀린다) */
  async watch() {
    const [seen, alerted] = await Promise.all([
      this.prisma.setting.findUnique({ where: { key: SEEN } }),
      this.prisma.setting.findUnique({ where: { key: ALERTED } }),
    ]);
    if (typeof seen?.value !== 'string' || alerted) return;
    const ago = Date.now() - Date.parse(seen.value);
    if (ago < OFFLINE_MS) return;
    await this.setSetting(ALERTED, new Date().toISOString());
    await this.notifications.notifyAdmins({
      kind: 'collector.offline',
      title: '맥미니 수집기 연락이 끊겼어요',
      body: `${Math.round(ago / 60_000)}분째 연락이 없어요. 맥미니 전원 · 인터넷을 확인해 주세요.`,
      link: '/conn',
    });
  }

  // ───────────── 네이버 플레이스 (메뉴 naver) ─────────────

  async placeId() {
    const s = await this.prisma.setting.findUnique({ where: { key: PLACE } });
    return typeof s?.value === 'string' ? s.value : null;
  }

  async place() {
    const [placeId, stats, jobs, seen] = await Promise.all([
      this.placeId(),
      this.prisma.placeStat.findMany({ orderBy: { date: 'desc' }, take: 90 }),
      this.prisma.job.findMany({
        where: { kind: 'naver.place-stats' },
        orderBy: { createdAt: 'desc' },
        take: 1,
      }),
      this.prisma.setting.findUnique({ where: { key: SEEN } }),
    ]);
    const last = jobs[0];
    return {
      placeId,
      agentSeenAt: typeof seen?.value === 'string' ? seen.value : null,
      collector: !!process.env.COLLECTOR_TOKEN,
      last: last
        ? {
            status: last.status,
            createdAt: last.createdAt.toISOString(),
            finishedAt: last.finishedAt?.toISOString() ?? null,
            error: last.error,
          }
        : null,
      stats: stats.map((s) => ({
        date: s.date.toISOString().slice(0, 10),
        visitorReviews: s.visitorReviews,
        blogReviews: s.blogReviews,
        rating: s.rating,
      })),
    };
  }

  async setPlace(u: AuthUser, place: string) {
    const id = placeIdOf(place);
    if (id === undefined)
      throw new BadRequestException(
        '플레이스 번호를 찾지 못했어요. 네이버 지도에서 업체를 열고 주소창의 주소를 붙여 넣어 주세요.',
      );
    if (id) await this.setSetting(PLACE, id);
    else await this.prisma.setting.deleteMany({ where: { key: PLACE } });
    await this.audit.log({
      actor: u,
      action: 'place.set',
      target: 'Setting',
      targetId: PLACE,
      diff: { placeId: id },
    });
    return this.place();
  }

  /** 수집기에 맡긴다. 같은 때(trigger 키)에 두 번 쌓이지 않게 */
  async collect(trigger: string) {
    const placeId = await this.placeId();
    if (!placeId) return null;
    return this.jobs.enqueue(
      'naver.place-stats',
      { storeId: 'hq', placeId },
      { dedupeKey: `place.stats:${placeId}:${trigger}`, maxAttempts: 3 },
    );
  }

  async collectNow(u: AuthUser) {
    if (!(await this.placeId()))
      throw new BadRequestException('플레이스 번호를 먼저 넣어 주세요.');
    await this.collect(`manual:${Math.floor(Date.now() / 600_000)}`);
    await this.audit.log({
      actor: u,
      action: 'place.collect',
      target: 'Setting',
      targetId: PLACE,
    });
    return this.place();
  }
}
