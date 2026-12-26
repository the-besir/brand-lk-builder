import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Prisma, UserKind } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { decryptField, encryptField } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  FB_API,
  IG_API,
  TH_API,
  metaGet,
  metaPostForm,
  shouldRefresh,
  type MetaCred,
  type MetaOauth,
} from './meta.client';

export type MetaCh = 'ig' | 'th';
export const META_CHS: MetaCh[] = ['ig', 'th'];
const LABEL: Record<MetaCh, string> = { ig: '인스타', th: '스레드' };

/** 라이트와 같은 권한: 올리기 + 댓글 읽기 · 답글 (예전에 올리기만 허용하고 연결했으면 다시 연결해야 댓글이 된다) */
const IG_SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_comments',
];
const TH_SCOPES = [
  'threads_basic',
  'threads_content_publish',
  'threads_read_replies',
  'threads_manage_replies',
];

/** ExternalAccount(kind meta).oauth 모양: 채널마다 MetaOauth JSON 을 encryptField 로 */
type Stored = Partial<Record<MetaCh, string>> & {
  err?: Partial<Record<MetaCh, string>>;
};

interface OauthState {
  typ: 'meta-oauth';
  ch: MetaCh;
  uid: string;
  kind: UserKind;
  redirect: string;
}

const KEY = { kind: 'meta', scope: 'company' } as const;
const strip = (v: string) => v.replace(/\/$/, '');
const adminUrl = () => strip(process.env.ADMIN_URL || 'http://localhost:15001');

/** 화면에 보일 채널 상태 */
export interface MetaChannelStatus {
  /** 앱 키(META_*_APP_ID · SECRET)가 서버에 있어 로그인으로 연결할 수 있는지 */
  configured: boolean;
  /** 게시에 쓸 토큰: oauth(연결 화면에서 로그인) · env(예전 서버 환경변수) · null(없음) */
  via: 'oauth' | 'env' | null;
  username: string | null;
  connectedAt: string | null;
  expiresAt: string | null;
  error: string | null;
}

/**
 * 인스타 · 스레드 OAuth 연결 (라이트 connections.service 의 OAuth 부분을 회사 하나 기준으로).
 * - 연결 화면 '연결' → start 가 Meta 로그인 주소를 준다 → Meta 가 callback 으로 코드를 돌려준다
 *   → 짧은 토큰 → 60일 토큰 → ExternalAccount(meta).oauth 에 암호화해 저장 → 연결 화면으로 돌아감
 * - 앱 키는 라이트와 같은 이름: META_IG_APP_ID · META_IG_APP_SECRET (· META_IG_CONFIG_ID), META_TH_APP_ID · META_TH_APP_SECRET
 * - 돌아올 주소는 API_URL(이 서버의 공개 주소)/api/v1/meta-oauth/{ig|th}/callback. Meta 앱 설정에 넣어 둬야 한다
 * - 60일 토큰은 루틴 sns.token 이 만료 전에 연장한다
 */
@Injectable()
export class MetaOauthService {
  private readonly logger = new Logger(MetaOauthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  // ───────── 저장

  private async stored(): Promise<Stored> {
    const r = await this.prisma.externalAccount.findUnique({
      where: { kind_scope: KEY },
    });
    return (r?.oauth ?? {}) as Stored;
  }

  private async save(s: Stored) {
    const oauth = s as unknown as Prisma.InputJsonValue;
    await this.prisma.externalAccount.upsert({
      where: { kind_scope: KEY },
      create: { ...KEY, oauth },
      update: { oauth },
    });
  }

  private read(s: Stored, ch: MetaCh): MetaOauth | null {
    try {
      const raw = decryptField(s[ch]);
      const o = raw ? (JSON.parse(raw) as MetaOauth) : null;
      return o?.accessToken ? o : null;
    } catch {
      return null;
    }
  }

  async tokens(): Promise<Partial<Record<MetaCh, MetaOauth>>> {
    const s = await this.stored();
    const out: Partial<Record<MetaCh, MetaOauth>> = {};
    for (const ch of META_CHS) {
      const o = this.read(s, ch);
      if (o) out[ch] = o;
    }
    return out;
  }

  private envCred(ch: MetaCh): MetaCred | null {
    const e = process.env;
    if (ch === 'ig')
      return e.META_IG_USER_ID && e.META_IG_TOKEN
        ? {
            base: strip(e.META_GRAPH_URL || FB_API),
            userId: e.META_IG_USER_ID,
            token: e.META_IG_TOKEN,
          }
        : null;
    return e.THREADS_USER_ID && e.THREADS_TOKEN
      ? {
          base: strip(e.THREADS_GRAPH_URL || TH_API),
          userId: e.THREADS_USER_ID,
          token: e.THREADS_TOKEN,
        }
      : null;
  }

  /** 게시에 쓸 계정. 연결 화면 OAuth 토큰이 먼저, 없으면 환경변수 */
  async cred(ch: MetaCh): Promise<MetaCred | null> {
    const o = (await this.tokens())[ch];
    if (o)
      return {
        base: ch === 'th' ? TH_API : o.via === 'fb' ? FB_API : IG_API,
        userId: o.userId,
        token: o.accessToken,
        username: o.username,
      };
    return this.envCred(ch);
  }

  /** 올릴 수 있는 계정 (sns 화면에서 본다): 연결됐으면 계정 이름(환경변수 토큰이면 ''), 아니면 null */
  async ready(): Promise<Record<MetaCh, string | null>> {
    const [ig, th] = await Promise.all([this.cred('ig'), this.cred('th')]);
    const name = (c: MetaCred | null) =>
      c ? (c.username ? `@${c.username}` : '') : null;
    return { ig: name(ig), th: name(th) };
  }

  async status(): Promise<Record<MetaCh, MetaChannelStatus>> {
    const s = await this.stored();
    const one = (ch: MetaCh): MetaChannelStatus => {
      const o = this.read(s, ch);
      return {
        configured: !!this.appKeys(ch),
        via: o ? 'oauth' : this.envCred(ch) ? 'env' : null,
        username: o ? `@${o.username}` : null,
        connectedAt: o?.savedAt ?? null,
        expiresAt: o?.expiresAt ?? null,
        error: s.err?.[ch] ?? null,
      };
    };
    return { ig: one('ig'), th: one('th') };
  }

  /** 게시 · 연장이 토큰 문제로 실패했을 때 남겨 연결 화면에 '다시 연결'을 띄운다 */
  async flag(ch: MetaCh, msg: string | null) {
    const s = await this.stored();
    if ((s.err?.[ch] ?? null) === msg) return;
    const err = { ...(s.err ?? {}) };
    if (msg) err[ch] = msg.slice(0, 300);
    else delete err[ch];
    await this.save({ ...s, err });
  }

  // ───────── 로그인

  private appKeys(ch: MetaCh) {
    const id = process.env[ch === 'ig' ? 'META_IG_APP_ID' : 'META_TH_APP_ID'];
    const secret =
      process.env[ch === 'ig' ? 'META_IG_APP_SECRET' : 'META_TH_APP_SECRET'];
    if (!id || !secret) return null;
    // 인스타 새 앱(2026~)은 통합 로그인: 구성 ID 가 있으면 비즈니스용 Facebook 로그인 창을 쓴다
    const configId = ch === 'ig' ? process.env.META_IG_CONFIG_ID || null : null;
    return { id, secret, configId };
  }

  private app(ch: MetaCh) {
    const a = this.appKeys(ch);
    if (!a)
      throw new ServiceUnavailableException(
        `${LABEL[ch]} 연결 키가 서버에 없어요 (${ch === 'ig' ? 'META_IG_APP_ID · META_IG_APP_SECRET' : 'META_TH_APP_ID · META_TH_APP_SECRET'}).`,
      );
    return a;
  }

  private chOf(v: string): MetaCh {
    if (v !== 'ig' && v !== 'th')
      throw new BadRequestException('인스타 · 스레드만 연결할 수 있어요.');
    return v;
  }

  /** state 는 로그인 토큰과 다른 키로 서명해 로그인 토큰으로 쓰이지 않게 한다 */
  private stateOpts() {
    return { secret: `${process.env.JWT_SECRET}:meta-oauth` };
  }

  /** Meta 로그인 주소. serverUrl 은 API_URL 이 없을 때 요청에서 읽은 이 서버 주소 */
  start(u: AuthUser, chRaw: string, serverUrl: string) {
    const ch = this.chOf(chRaw);
    const a = this.app(ch);
    const redirect = `${strip(process.env.API_URL || serverUrl)}/api/v1/meta-oauth/${ch}/callback`;
    const state = this.jwt.sign(
      {
        typ: 'meta-oauth',
        ch,
        uid: u.id,
        kind: u.kind,
        redirect,
      } satisfies OauthState,
      { ...this.stateOpts(), expiresIn: '15m' },
    );
    if (a.configId)
      return {
        url: `https://www.facebook.com/dialog/oauth?${new URLSearchParams({
          client_id: a.id,
          config_id: a.configId,
          display: 'popup',
          override_default_response_type: 'true',
          redirect_uri: redirect,
          response_type: 'code',
          state,
          // 브라우저의 페이스북 계정으로 바로 넘어가지 않고 로그인 방법(인스타 계정 포함)을 고르게
          prompt: 'login',
        })}`,
      };
    const qs = new URLSearchParams({
      client_id: a.id,
      redirect_uri: redirect,
      response_type: 'code',
      scope: (ch === 'ig' ? IG_SCOPES : TH_SCOPES).join(','),
      state,
    });
    // 스레드 #weblink: 휴대폰에서 스레드 앱이 이 주소를 가로채 열지 않게 (스레드 앱 링크 설정의 제외 표시)
    return {
      url:
        ch === 'ig'
          ? `https://www.instagram.com/oauth/authorize?${qs}`
          : `https://www.threads.com/oauth/authorize?${qs}#weblink`,
    };
  }

  /** Meta 에서 돌아옴: 코드 → 토큰 → 저장. 돌아갈 연결 화면 주소를 돌려준다 */
  async callback(
    chRaw: string,
    code: string | undefined,
    state: string | undefined,
    error?: string,
  ) {
    const back = (q: string) => `${adminUrl()}/conn?${q}`;
    if (chRaw !== 'ig' && chRaw !== 'th') return back('meta_error=channel');
    const ch = chRaw;
    if (error || !code || !state)
      return back(
        `meta_error=${encodeURIComponent(error ?? 'denied')}&ch=${ch}`,
      );
    let st: OauthState;
    try {
      st = this.jwt.verify<OauthState>(state, this.stateOpts());
    } catch {
      return back(`meta_error=state&ch=${ch}`);
    }
    if (st.typ !== 'meta-oauth' || st.ch !== ch)
      return back(`meta_error=state&ch=${ch}`);
    try {
      const a = { ...this.app(ch), redirect: st.redirect };
      const o =
        ch === 'th'
          ? await this.thToken(a, code)
          : a.configId
            ? await this.igUnifiedToken(a, code)
            : await this.igToken(a, code);
      const s = await this.stored();
      const err = { ...(s.err ?? {}) };
      delete err[ch];
      await this.save({ ...s, [ch]: encryptField(JSON.stringify(o)), err });
      await this.audit.log({
        actor: { id: st.uid, kind: st.kind },
        action: 'conn.meta.connect',
        target: 'ExternalAccount',
        targetId: 'meta',
        diff: { channel: ch, username: o.username },
      });
      return back(`meta_ok=${ch}`);
    } catch (e) {
      this.logger.warn(`${LABEL[ch]} 연결 실패: ${(e as Error).message}`);
      return back(
        `meta_error=${encodeURIComponent((e as Error).message.slice(0, 160))}&ch=${ch}`,
      );
    }
  }

  async disconnect(u: AuthUser, chRaw: string) {
    const ch = this.chOf(chRaw);
    const s = await this.stored();
    const next: Stored = { ...s, err: { ...(s.err ?? {}) } };
    delete next[ch];
    delete next.err![ch];
    await this.save(next);
    await this.audit.log({
      actor: u,
      action: 'conn.meta.disconnect',
      target: 'ExternalAccount',
      targetId: 'meta',
      diff: { channel: ch },
    });
  }

  /** 통합 로그인(비즈니스용 Facebook 로그인, 구성 ID): 코드 → 토큰 → 허용한 인스타 계정 → 사용자 이름 */
  private async igUnifiedToken(
    a: { id: string; secret: string; redirect: string },
    code: string,
  ): Promise<MetaOauth> {
    const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
    let tok = await metaGet<{ access_token: string; expires_in?: number }>(
      `${FB_API}/oauth/access_token?${q({ client_id: a.id, client_secret: a.secret, redirect_uri: a.redirect, code })}`,
      '인스타',
    );
    // 사용자 토큰(짧은 것)이면 60일 토큰으로. 시스템 사용자 토큰은 expires_in 이 없다
    if (tok.expires_in && tok.expires_in < 30 * 86_400)
      tok = await metaGet<{ access_token: string; expires_in?: number }>(
        `${FB_API}/oauth/access_token?${q({ grant_type: 'fb_exchange_token', client_id: a.id, client_secret: a.secret, fb_exchange_token: tok.access_token })}`,
        '인스타',
      );
    const t = tok.access_token;
    const dbg = await metaGet<{
      data?: {
        user_id?: string;
        expires_at?: number;
        granular_scopes?: { scope: string; target_ids?: string[] }[];
      };
    }>(
      `${FB_API}/debug_token?${q({ input_token: t, access_token: `${a.id}|${a.secret}` })}`,
      '인스타',
    );
    const assigned = await metaGet<{ data?: { id: string }[] }>(
      `${FB_API}/me/assigned_instagram_accounts?${q({ fields: 'id,username', access_token: t })}`,
      '인스타',
    ).catch(() => ({ data: [] as { id: string }[] }));
    const scopes = dbg.data?.granular_scopes ?? [];
    let igIds = [
      ...(assigned.data ?? []).map((x) => x.id),
      ...new Set(
        scopes
          .filter((g) => /^instagram_/.test(g.scope))
          .flatMap((g) => g.target_ids ?? []),
      ),
    ];
    // 페이지에 붙은 인스타로 허용했으면 페이지에서 찾는다
    if (!igIds.length) {
      const pages = await metaGet<{
        data?: { instagram_business_account?: { id: string } }[];
      }>(
        `${FB_API}/me/accounts?${q({ fields: 'instagram_business_account', access_token: t })}`,
        '인스타',
      ).catch(() => ({ data: [] }));
      igIds = (pages.data ?? [])
        .map((p) => p.instagram_business_account?.id)
        .filter((x): x is string => !!x);
    }
    if (!igIds.length)
      throw new Error(
        '허용한 인스타 계정이 없어요. 연결할 때 인스타 계정을 골라 주세요',
      );
    const me = await metaGet<{ id: string; username: string }>(
      `${FB_API}/${igIds[0]}?${q({ fields: 'id,username', access_token: t })}`,
      '인스타',
    );
    const now = Date.now();
    const exp = tok.expires_in
      ? now + tok.expires_in * 1000
      : dbg.data?.expires_at
        ? dbg.data.expires_at * 1000
        : 0;
    return {
      accessToken: t,
      userId: String(me.id),
      appUserId: dbg.data?.user_id ? String(dbg.data.user_id) : undefined,
      username: me.username,
      via: 'fb',
      savedAt: new Date(now).toISOString(),
      ...(exp ? { expiresAt: new Date(exp).toISOString() } : {}),
    };
  }

  private async igToken(
    a: { id: string; secret: string; redirect: string },
    code: string,
  ): Promise<MetaOauth> {
    const short = await metaPostForm<{
      access_token: string;
      user_id: number | string;
    }>(
      'https://api.instagram.com/oauth/access_token',
      {
        client_id: a.id,
        client_secret: a.secret,
        grant_type: 'authorization_code',
        redirect_uri: a.redirect,
        code,
      },
      '인스타',
    );
    const long = await metaGet<{ access_token: string; expires_in?: number }>(
      `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(a.secret)}&access_token=${encodeURIComponent(short.access_token)}`,
      '인스타',
    );
    const me = await metaGet<{
      user_id?: string;
      id: string;
      username: string;
    }>(
      `${IG_API}/me?fields=user_id,username&access_token=${encodeURIComponent(long.access_token)}`,
      '인스타',
    );
    const now = Date.now();
    return {
      accessToken: long.access_token,
      userId: String(me.user_id ?? me.id ?? short.user_id),
      appUserId: String(me.id ?? short.user_id),
      username: me.username,
      savedAt: new Date(now).toISOString(),
      ...(long.expires_in
        ? { expiresAt: new Date(now + long.expires_in * 1000).toISOString() }
        : {}),
    };
  }

  private async thToken(
    a: { id: string; secret: string; redirect: string },
    code: string,
  ): Promise<MetaOauth> {
    const short = await metaPostForm<{
      access_token: string;
      user_id: number | string;
    }>(
      'https://graph.threads.net/oauth/access_token',
      {
        client_id: a.id,
        client_secret: a.secret,
        grant_type: 'authorization_code',
        redirect_uri: a.redirect,
        code,
      },
      '스레드',
    );
    const long = await metaGet<{ access_token: string; expires_in?: number }>(
      `https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(a.secret)}&access_token=${encodeURIComponent(short.access_token)}`,
      '스레드',
    );
    const me = await metaGet<{ id: string; username: string }>(
      `${TH_API}/me?fields=id,username&access_token=${encodeURIComponent(long.access_token)}`,
      '스레드',
    );
    const now = Date.now();
    return {
      accessToken: long.access_token,
      userId: String(me.id ?? short.user_id),
      appUserId: String(short.user_id ?? me.id),
      username: me.username,
      savedAt: new Date(now).toISOString(),
      ...(long.expires_in
        ? { expiresAt: new Date(now + long.expires_in * 1000).toISOString() }
        : {}),
    };
  }

  // ───────── 연장 (루틴 sns.token)

  private refreshOne(ch: MetaCh, o: MetaOauth) {
    const t = encodeURIComponent(o.accessToken);
    if (ch === 'ig' && o.via === 'fb') {
      const a = this.app('ig');
      return metaGet<{ access_token?: string; expires_in?: number }>(
        `${FB_API}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(a.id)}&client_secret=${encodeURIComponent(a.secret)}&fb_exchange_token=${t}`,
        LABEL[ch],
      );
    }
    return metaGet<{ access_token?: string; expires_in?: number }>(
      ch === 'ig'
        ? `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${t}`
        : `https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${t}`,
      LABEL[ch],
    );
  }

  /** 60일 토큰을 만료 전에 연장. 실패하면 연결 화면에 오류를 남긴다 */
  async refreshTokens() {
    const s = await this.stored();
    const lines: string[] = [];
    let items = 0;
    const next: Stored = { ...s, err: { ...(s.err ?? {}) } };
    for (const ch of META_CHS) {
      const o = this.read(s, ch);
      if (!o || !shouldRefresh(o)) continue;
      items++;
      try {
        const j = await this.refreshOne(ch, o);
        if (!j.access_token) throw new Error('새 토큰이 오지 않았어요');
        const now = new Date();
        next[ch] = encryptField(
          JSON.stringify({
            ...o,
            accessToken: j.access_token,
            refreshedAt: now.toISOString(),
            ...(j.expires_in
              ? {
                  expiresAt: new Date(
                    now.getTime() + j.expires_in * 1000,
                  ).toISOString(),
                }
              : {}),
          } satisfies MetaOauth),
        );
        delete next.err![ch];
        lines.push(`${LABEL[ch]} @${o.username} 연장`);
      } catch (e) {
        const msg = `토큰 연장 실패: ${(e as Error).message}`.slice(0, 300);
        next.err![ch] = msg;
        lines.push(`${LABEL[ch]} @${o.username} ${msg}`);
      }
    }
    if (items) await this.save(next);
    return { items, lines };
  }
}
