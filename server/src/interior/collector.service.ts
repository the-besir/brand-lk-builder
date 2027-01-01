import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  COLLECTOR_KINDS,
  EXTERNAL_ACCOUNTS,
  type CollectorKind,
  type ExternalAccountKind,
} from '@the-besir/shared';
import { decryptField } from '../common/crypto';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  LAND_KIND,
  landRemember,
  landRememberExtra,
  landView,
  type LandParams,
} from './land-cache';
import { InquiryService } from './inquiry.service';
import { NaverPlaceService } from './naver-place.service';

const SEEN = 'agent.lastSeen';
const INFO = 'agent.info';
const ALERTED = 'agent.alertedAt';
const HB_MSG = '맥미니 로그인 프로필';
/** 수집기가 맡은 일은 10분 안에 끝내거나 다시 대기열로 (규격 v1) */
const COLLECTOR_LEASE_MS = 10 * 60_000;
const OFFLINE_MS = 60 * 60_000;
const KST = 9 * 3_600_000;
/**
 * 오늘의집 상담 신청은 3분마다, 한국 시각 08~22시에만 (밤에는 사람이 안 보고, 너무 자주 열면 막힌다).
 * 2026-12-29 20분 → 3분: 문의가 들어오고 20분씩 기다리지 않게
 */
const OHOU_EVERY_MS = 3 * 60_000;
const OHOU_HOURS = [8, 22] as const;

/** 수집기 프로필 폴더 첫 이름 → 연결 화면의 계정 */
const PROFILE_KIND: Record<string, ExternalAccountKind> = {
  ohou: 'ohou',
  naver: 'naver_place',
};
const MAC_KINDS = EXTERNAL_ACCOUNTS.filter((a) => a.at === 'macmini').map(
  (a) => a.kind,
) as ExternalAccountKind[];

/** 같은 수집이 이만큼 연달아 실패하면 운영자에게 알린다 */
export const STREAK_ALERT = 3;
export type Streak = { n: number; alerted?: boolean };
const streakKey = (kind: string) => `agent.streak.${kind}`;

/** 연속 실패 수 갱신: 처음 STREAK_ALERT 번째 실패면 'fail', 알린 뒤 성공하면 'recover' 를 한 번씩 */
export function nextStreak(
  cur: Streak | undefined,
  ok: boolean,
): { next: Streak | null; alert: 'fail' | 'recover' | null } {
  if (ok) return { next: null, alert: cur?.alerted ? 'recover' : null };
  const n = (cur?.n ?? 0) + 1;
  const alert = !cur?.alerted && n >= STREAK_ALERT ? 'fail' : null;
  return { next: { n, alerted: !!cur?.alerted || alert === 'fail' }, alert };
}

/**
 * 맥미니 수집기 창구 (the-besir-collector 규격 v1, COLLECTOR_TOKEN) + 오늘의집 상담 신청.
 * - 살아 있음: 마지막 연락 시각 · 로그인 프로필을 남기고, 프로필로 연결 화면의 맥미니 계정 상태를 맞춘다(비밀번호는 서버에 없다)
 * - 1시간 넘게 연락이 없으면 대표에게 한 번 알린다 (루틴 시계가 watch 를 부른다)
 * - ohou.inquiries: 3분마다 맡기고, 결과는 문의 · 상담으로 (InquiryService.fromOhou). 네이버 플레이스 기록(naver.place-stats)은 2026-12-28 메뉴와 함께 뺐다
 */
@Injectable()
export class CollectorService {
  private readonly logger = new Logger(CollectorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
    private readonly inquiry: InquiryService,
    private readonly naver: NaverPlaceService,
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
      // 아이디 · 비밀번호로 연결한 계정은 수집 결과(done · fail)로 상태를 맞춘다
      if (row?.secret) continue;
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
        params:
          job.kind === 'ohou.inquiries'
            ? await this.withOhouLogin(job.params)
            : job.kind === 'naver.login'
              ? await this.naver.withLogin(job.params)
              : job.params,
        attempts: job.attempts,
      });
    }
    return out;
  }

  /** 오늘의집 아이디 · 비밀번호를 이번 응답에만 붙인다 (작업 기록 · DB 의 params 에는 남기지 않는다) */
  private async withOhouLogin(params: Prisma.JsonValue) {
    const base =
      params && typeof params === 'object' && !Array.isArray(params)
        ? params
        : {};
    const row = await this.prisma.externalAccount.findUnique({
      where: { kind_scope: { kind: 'ohou', scope: 'company' } },
    });
    if (!row?.secret) return base;
    try {
      const c = JSON.parse(decryptField(row.secret) ?? '{}') as {
        u?: string;
        p?: string;
      };
      return c.u && c.p ? { ...base, username: c.u, password: c.p } : base;
    } catch {
      this.logger.warn('오늘의집 로그인 정보를 풀지 못했어요');
      return base;
    }
  }

  private async ohouStatus(status: string, message: string) {
    await this.prisma.externalAccount.updateMany({
      where: { kind: 'ohou', scope: 'company', secret: { not: null } },
      data: { status, message: message.slice(0, 200), checkedAt: new Date() },
    });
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
    if (job.kind === 'ohou.inquiries') {
      const n = Array.isArray(result.inquiries) ? result.inquiries.length : 0;
      await this.ohouStatus('connected', `상담 신청 ${n}건 확인`);
      await this.inquiry
        .fromOhou(result)
        .catch((e: Error) =>
          this.logger.warn(`오늘의집 상담 신청 넣기 오류: ${e.message}`),
        );
    }
    if (job.kind.startsWith('naver.') && job.kind !== LAND_KIND)
      await this.naver
        .done(job.kind, (job.params ?? {}) as Record<string, unknown>, result)
        .catch((e: Error) =>
          this.logger.warn(`네이버 플레이스 결과 넣기 오류: ${e.message}`),
        );
    // 네이버 부동산 결과는 화면이 읽기 전에 바로 기억한다 (미리 찾기도 이걸로 쓰인다)
    if (job.kind === LAND_KIND)
      await landRemember(
        this.prisma,
        job.params as LandParams,
        landView('DONE', null, result),
      )
        .then(() => landRememberExtra(this.prisma, result))
        .catch((e: Error) =>
          this.logger.warn(`부동산 결과 기억 오류: ${e.message}`),
        );
    await this.trackStreak(job.kind, true).catch(() => undefined);
    return { ok: true };
  }

  /**
   * 같은 수집이 STREAK_ALERT 번 연달아 실패하면 운영자에게 한 번, 다시 되면 한 번 더 알린다.
   * 사이트가 자동 접속을 막는 것처럼 '다시 로그인'으로 잡히지 않는 실패도 놓치지 않게.
   */
  private async trackStreak(kind: string, ok: boolean, error?: string) {
    const key = streakKey(kind);
    const row = await this.prisma.setting.findUnique({ where: { key } });
    if (ok && !row) return;
    const { next, alert } = nextStreak(row?.value as Streak | undefined, ok);
    if (next) await this.setSetting(key, next);
    else await this.prisma.setting.deleteMany({ where: { key } });
    if (alert === 'fail')
      await this.notifications.notifyOperators({
        kind: 'collector.streak',
        title: `맥미니 수집기: ${kind} 가 계속 실패해요`,
        body: `${STREAK_ALERT}번 연달아 실패했어요. 마지막 오류: ${(error ?? '').slice(0, 150)}`,
        link: '/conn',
      });
    if (alert === 'recover')
      await this.notifications.notifyOperators({
        kind: 'collector.recovered',
        title: `맥미니 수집기: ${kind} 가 다시 돼요`,
        link: '/conn',
      });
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
    await this.trackStreak(job.kind, false, error).catch(() => undefined);
    if (job.kind === 'ohou.inquiries' && needsLogin)
      await this.ohouStatus('login_failed', error);
    if (job.kind.startsWith('naver.') && job.kind !== LAND_KIND)
      await this.naver
        .fail(
          job.kind,
          (job.params ?? {}) as Record<string, unknown>,
          error,
          needsLogin,
        )
        .catch(() => undefined);
    if (needsLogin)
      await this.notifications.notifyAdmins({
        kind: 'collector.login',
        title: '맥미니 로그인이 필요해요',
        body: `${job.kind}: ${error.slice(0, 150)}`,
        link: '/conn',
      });
    return { ok: true };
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

  // ───────────── 오늘의집 상담 신청 ─────────────

  /**
   * 루틴 시계(1분마다)가 부른다. 3분 칸마다 한 번 수집기에 맡긴다.
   * 수집기 키가 있고, 연결 화면의 오늘의집이 연결됨(맥미니에 로그인 프로필이 있음)이고, 루틴을 끄지 않았을 때만.
   * 맥미니가 꺼져 있어 아직 안 가져간 일이 있으면 더 쌓지 않는다
   */
  async ohouTick(now = new Date()) {
    if (!process.env.COLLECTOR_TOKEN) return null;
    const h = new Date(now.getTime() + KST).getUTCHours();
    if (h < OHOU_HOURS[0] || h >= OHOU_HOURS[1]) return null;
    const [routine, account, pending] = await Promise.all([
      this.prisma.routine.findUnique({ where: { key: 'ohou.inquiries' } }),
      this.prisma.externalAccount.findUnique({
        where: { kind_scope: { kind: 'ohou', scope: 'company' } },
      }),
      this.prisma.job.count({
        where: {
          kind: 'ohou.inquiries',
          status: { in: ['QUEUED', 'LEASED', 'RUNNING'] },
        },
      }),
    ]);
    if (routine && !routine.enabled) return null;
    // 아이디 · 비밀번호로 연결했으면 로그인 실패 전까지 계속 (풀려도 수집기가 다시 로그인한다)
    const ready = account?.secret
      ? account.status !== 'login_failed'
      : account?.status === 'connected';
    if (!ready || pending) return null;
    const slot = Math.floor(now.getTime() / OHOU_EVERY_MS);
    return this.jobs.enqueue(
      'ohou.inquiries',
      { scope: 'hq' },
      { dedupeKey: `ohou.inquiries:${slot}`, maxAttempts: 2 },
    );
  }

  /** 연결 화면에서 아이디 · 비밀번호를 넣은 직후: 시간대와 관계없이 바로 한 번 */
  async ohouNow() {
    if (!process.env.COLLECTOR_TOKEN) return null;
    const pending = await this.prisma.job.count({
      where: {
        kind: 'ohou.inquiries',
        status: { in: ['QUEUED', 'LEASED', 'RUNNING'] },
      },
    });
    if (pending) return null;
    return this.jobs.enqueue(
      'ohou.inquiries',
      { scope: 'hq' },
      { dedupeKey: `ohou.inquiries:now:${Date.now()}`, maxAttempts: 1 },
    );
  }
}
