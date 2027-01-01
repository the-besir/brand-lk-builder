import { BadRequestException, Injectable } from '@nestjs/common';
import {
  EXTERNAL_ACCOUNTS,
  EXTERNAL_KINDS,
  type ExternalAccountKind,
} from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import { encryptField } from '../common/crypto';
import type { AuthUser } from '../auth/auth.types';
import { StorageService } from '../files/storage.service';
import { CollectorService } from './collector.service';
import { LitlyService } from './litly.service';
import { MetaOauthService } from './meta-oauth.service';
import { NaverPlaceService } from './naver-place.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AccountLoginDto, UpdateAccountDto } from './conn.dto';

const DAY = 86_400_000;

/** 아이디는 일부만 남긴다: abcdef → abc***, name@mail.com → na***@mail.com */
export function maskId(v: string) {
  const t = v.trim();
  if (!t) return '';
  const at = t.indexOf('@');
  if (at > 0) return `${t.slice(0, Math.min(2, at))}***${t.slice(at)}`;
  return `${t.slice(0, Math.min(3, Math.ceil(t.length / 2)))}***`;
}

/**
 * 연결 (메뉴 conn). 서버 설정 상태와 외부 계정 연결 상태를 한 화면에.
 * - 서버: DB · 파일 저장소 · 작업 처리기 · 주소 환경변수
 * - 외부 계정: EXTERNAL_ACCOUNTS 목록에 ExternalAccount 상태를 붙인다. 콘솔은 표시용 아이디(가려서 저장) · 메모만 고친다.
 *   맥미니 계정 상태는 수집기가 5분마다 보내는 로그인 프로필로 맞춘다(collector.service).
 *   Meta(인스타 · 스레드)는 연결 화면에서 로그인(OAuth)으로 연결한다(meta-oauth.service). 예전 서버 환경변수 토큰도 그대로 쓴다.
 *   오늘의집은 연결 화면에서 아이디 · 비밀번호를 받아 secret 에 암호화해 둔다. 맥미니 수집기가 일을 가져갈 때만 풀어서 넘기고(collector.lease),
 *   로그인이 풀려 있으면 수집기가 그걸로 다시 로그인한다. 응답 · 감사 기록에는 비밀번호를 남기지 않는다(hasLogin 만).
 */
@Injectable()
export class ConnService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly meta: MetaOauthService,
    private readonly collector: CollectorService,
    private readonly litly: LitlyService,
    private readonly naver: NaverPlaceService,
  ) {}

  async overview() {
    const since = new Date(Date.now() - DAY);
    const t0 = Date.now();
    const [dbOk, storage, rows, failed24h, queued, agent, meta, litly] =
      await Promise.all([
        this.prisma.$queryRaw`SELECT 1`.then(
          () => true,
          () => false,
        ),
        this.storage.check(),
        this.prisma.externalAccount.findMany({ where: { scope: 'company' } }),
        this.prisma.job.count({
          where: { status: 'FAILED', finishedAt: { gte: since } },
        }),
        this.prisma.job.count({ where: { status: 'QUEUED' } }),
        this.prisma.setting.findMany({
          where: { key: { in: ['agent.lastSeen', 'agent.info'] } },
        }),
        this.meta.status(),
        this.litly.status(),
      ]);
    const dbMs = Date.now() - t0;
    const seen = agent.find((x) => x.key === 'agent.lastSeen')?.value;
    const seenAt = typeof seen === 'string' ? seen : null;
    const info = (agent.find((x) => x.key === 'agent.info')?.value ?? null) as {
      worker?: string;
      version?: string | null;
      profiles?: string[];
    } | null;
    const byKind = new Map(rows.map((r) => [r.kind, r]));
    const env = (k: string) => !!process.env[k];

    return {
      server: [
        {
          key: 'db',
          label: '데이터베이스',
          ok: dbOk,
          message: dbOk ? `응답 ${dbMs}ms` : '연결되지 않아요',
        },
        { key: 'storage', label: '사진 · 파일 저장소', ...storage },
        {
          key: 'portal',
          label: '고객 페이지 주소',
          ok: env('PORTAL_URL'),
          message: env('PORTAL_URL')
            ? process.env.PORTAL_URL!
            : '환경변수 PORTAL_URL 이 없어요 (고객 링크 · 문자에 쓰여요)',
        },
        {
          key: 'worker',
          label: '작업 처리기',
          ok: failed24h === 0,
          message: `${process.env.JOB_WORKER === 'off' ? '이 서버에선 꺼짐 · ' : ''}대기 ${queued}건 · 24시간 실패 ${failed24h}건`,
        },
      ],
      agentSeenAt: seenAt,
      agent: info,
      collector: !!process.env.COLLECTOR_TOKEN,
      meta,
      litly,
      accounts: EXTERNAL_ACCOUNTS.map((a) => {
        const r = byKind.get(a.kind);
        if (a.kind === 'meta') {
          const on = (['ig', 'th'] as const)
            .filter((ch) => meta[ch].via)
            .map(
              (ch) =>
                `${ch === 'ig' ? '인스타' : '스레드'} ${meta[ch].username ?? '(서버 토큰)'}`,
            );
          const bad = meta.ig.error || meta.th.error;
          return {
            ...a,
            status: bad ? 'expired' : on.length ? 'connected' : 'not_set',
            username: r?.username ?? null,
            note: r?.note ?? null,
            message: on.length ? on.join(' · ') : null,
            checkedAt: null,
          };
        }
        return {
          ...a,
          status: r?.status ?? 'not_set',
          username: r?.username ?? null,
          note: r?.note ?? null,
          message: r?.message ?? null,
          checkedAt: r?.checkedAt?.toISOString() ?? null,
          hasLogin: !!r?.secret,
        };
      }),
    };
  }

  private kindOf(kind: string): ExternalAccountKind {
    if (!(EXTERNAL_KINDS as string[]).includes(kind))
      throw new BadRequestException('없는 계정 종류예요.');
    return kind as ExternalAccountKind;
  }

  async update(u: AuthUser, kindRaw: string, d: UpdateAccountDto) {
    const kind = this.kindOf(kindRaw);
    if (
      d.note &&
      /(비번|비밀\s*번호|암호|password|passwd|\bpw)\s*[:=：]?\s*\S/i.test(
        d.note,
      )
    )
      throw new BadRequestException(
        '메모에 비밀번호는 적지 마세요. 비밀번호는 맥미니에만 둬요.',
      );
    const data = {
      ...(d.username !== undefined && {
        username: d.username ? maskId(d.username) : null,
      }),
      ...(d.note !== undefined && { note: d.note?.trim() || null }),
    };
    await this.prisma.externalAccount.upsert({
      where: { kind_scope: { kind, scope: 'company' } },
      create: { kind, scope: 'company', ...data },
      update: data,
    });
    await this.audit.log({
      actor: u,
      action: 'conn.account.update',
      target: 'ExternalAccount',
      targetId: kind,
      diff: data,
    });
    return this.overview();
  }

  /** 오늘의집 · 네이버 플레이스(개발사 계정): 아이디 · 비밀번호를 암호화해 두고 맥미니가 바로 로그인해 보게 한다 */
  async setLogin(u: AuthUser, kindRaw: string, d: AccountLoginDto) {
    const kind = this.kindOf(kindRaw);
    if (kind !== 'ohou' && kind !== 'naver_place')
      throw new BadRequestException(
        '아이디 · 비밀번호로 연결하는 계정이 아니에요.',
      );
    const username = d.username.trim();
    if (!username || !d.password)
      throw new BadRequestException('아이디와 비밀번호를 넣어 주세요.');
    const data = {
      username: maskId(username),
      secret: encryptField(JSON.stringify({ u: username, p: d.password })),
      status: 'checking',
      message: '맥미니가 로그인해 보는 중이에요',
      checkedAt: new Date(),
    };
    await this.prisma.externalAccount.upsert({
      where: { kind_scope: { kind, scope: 'company' } },
      create: { kind, scope: 'company', ...data },
      update: data,
    });
    await this.audit.log({
      actor: u,
      action: 'conn.account.login',
      target: 'ExternalAccount',
      targetId: kind,
      diff: { username: data.username },
    });
    if (kind === 'ohou') await this.collector.ohouNow();
    else await this.naver.login();
    return this.overview();
  }

  /** 저장한 아이디 · 비밀번호를 지우고 수집을 멈춘다 */
  async clearLogin(u: AuthUser, kindRaw: string) {
    const kind = this.kindOf(kindRaw);
    await this.prisma.externalAccount.updateMany({
      where: { kind, scope: 'company' },
      data: { secret: null, status: 'not_set', message: null, checkedAt: null },
    });
    await this.audit.log({
      actor: u,
      action: 'conn.account.logout',
      target: 'ExternalAccount',
      targetId: kind,
    });
    return this.overview();
  }
}
