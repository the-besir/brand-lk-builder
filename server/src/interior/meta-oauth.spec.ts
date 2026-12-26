import { JwtService } from '@nestjs/jwt';
import type { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import type { PrismaService } from '../prisma/prisma.service';
import { shouldRefresh } from './meta.client';
import { MetaOauthService } from './meta-oauth.service';

const DAY = 86_400_000;
const u = { id: 'u1', kind: 'ADMIN' } as AuthUser;

function setup() {
  let row: { oauth: unknown } | null = null;
  const prisma = {
    externalAccount: {
      findUnique: jest.fn(() => Promise.resolve(row)),
      upsert: jest.fn((a: { create: { oauth: unknown } }) => {
        row = { oauth: a.create.oauth };
        return Promise.resolve(row);
      }),
    },
  } as unknown as PrismaService;
  const audit = { log: jest.fn() } as unknown as AuditService;
  const jwt = new JwtService({ secret: process.env.JWT_SECRET });
  return { svc: new MetaOauthService(prisma, jwt, audit), jwt };
}

describe('MetaOauthService', () => {
  const env = { ...process.env };
  const realFetch = global.fetch;
  beforeEach(() => {
    process.env = {
      ...env,
      JWT_SECRET: 'test-secret',
      DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      ADMIN_URL: 'https://admin.example',
      API_URL: 'https://api.example/',
      META_TH_APP_ID: 'th-app',
      META_TH_APP_SECRET: 'th-secret',
      META_IG_APP_ID: 'ig-app',
      META_IG_APP_SECRET: 'ig-secret',
    };
    delete process.env.META_IG_CONFIG_ID;
    delete process.env.THREADS_USER_ID;
    delete process.env.THREADS_TOKEN;
    delete process.env.META_IG_USER_ID;
    delete process.env.META_IG_TOKEN;
  });
  afterEach(() => {
    process.env = env;
    global.fetch = realFetch;
  });

  it('로그인 주소: API_URL 기준 돌아올 주소, state 는 로그인 토큰 키로는 안 풀린다', () => {
    const { svc, jwt } = setup();
    const { url } = svc.start(u, 'th', 'http://ignored');
    const q = new URL(url).searchParams;
    expect(url.startsWith('https://www.threads.com/oauth/authorize?')).toBe(
      true,
    );
    // 휴대폰에서 스레드 앱이 로그인 주소를 가로채지 않게
    expect(new URL(url).hash).toBe('#weblink');
    expect(q.get('redirect_uri')).toBe(
      'https://api.example/api/v1/meta-oauth/th/callback',
    );
    expect(() => jwt.verify<object>(q.get('state')!)).toThrow();
  });

  it('통합 로그인 구성 ID 가 있으면 페이스북 로그인 창', () => {
    process.env.META_IG_CONFIG_ID = 'cfg';
    const { svc } = setup();
    const { url } = svc.start(u, 'ig', 'http://x');
    expect(url.startsWith('https://www.facebook.com/dialog/oauth?')).toBe(true);
    expect(new URL(url).searchParams.get('config_id')).toBe('cfg');
  });

  it('state 가 틀리면 저장하지 않고 연결 화면으로', async () => {
    const { svc } = setup();
    expect(await svc.callback('th', 'code', 'bad')).toBe(
      'https://admin.example/conn?meta_error=state&ch=th',
    );
    expect(await svc.ready()).toEqual({ ig: null, th: null });
  });

  it('스레드: 코드 → 60일 토큰 저장, 게시는 그 토큰을 쓴다', async () => {
    const { svc } = setup();
    const state = new URL(svc.start(u, 'th', 'http://x').url).searchParams.get(
      'state',
    )!;
    const calls: string[] = [];
    global.fetch = jest.fn((url: string) => {
      calls.push(url);
      const body = url.includes('/oauth/access_token')
        ? { access_token: 'short', user_id: 42 }
        : url.includes('th_exchange_token')
          ? { access_token: 'long', expires_in: 60 * 86_400 }
          : { id: '42', username: 'lkbuilder' };
      return Promise.resolve(
        new Response(JSON.stringify(body), { status: 200 }),
      );
    });
    expect(await svc.callback('th', 'code', state)).toBe(
      'https://admin.example/conn?meta_ok=th',
    );
    expect(calls[0]).toBe('https://graph.threads.net/oauth/access_token');
    expect(await svc.cred('th')).toEqual({
      base: 'https://graph.threads.net/v1.0',
      userId: '42',
      token: 'long',
      username: 'lkbuilder',
    });
    const st = await svc.status();
    expect(st.th).toMatchObject({ via: 'oauth', username: '@lkbuilder' });
    expect(st.ig.via).toBeNull();

    await svc.disconnect(u, 'th');
    expect(await svc.cred('th')).toBeNull();
  });

  it('OAuth 연결이 없으면 예전 환경변수 토큰', async () => {
    process.env.THREADS_USER_ID = '7';
    process.env.THREADS_TOKEN = 'env-token';
    const { svc } = setup();
    expect(await svc.cred('th')).toMatchObject({
      userId: '7',
      token: 'env-token',
    });
    expect((await svc.status()).th.via).toBe('env');
  });

  it('거절하고 돌아오면 이유를 넘긴다', async () => {
    const { svc } = setup();
    expect(
      await svc.callback('ig', undefined, undefined, 'access_denied'),
    ).toBe('https://admin.example/conn?meta_error=access_denied&ch=ig');
  });
});

describe('shouldRefresh', () => {
  const now = Date.parse('2026-12-23T00:00:00Z');
  const ago = (d: number) => new Date(now - d * DAY).toISOString();
  it('하루 안에 받았으면 안 한다', () =>
    expect(shouldRefresh({ savedAt: ago(0.5) }, now)).toBe(false));
  it('만료 14일 안이면 한다', () =>
    expect(
      shouldRefresh(
        { savedAt: ago(2), expiresAt: new Date(now + 10 * DAY).toISOString() },
        now,
      ),
    ).toBe(true));
  it('7일 지나면 한다', () =>
    expect(shouldRefresh({ savedAt: ago(8) }, now)).toBe(true));
  it('통합 로그인 만료 없는 토큰은 안 한다', () =>
    expect(shouldRefresh({ savedAt: ago(30), via: 'fb' }, now)).toBe(false));
});
