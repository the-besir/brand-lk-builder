import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * 서버 API 중계(BFF). admin·landing 의 /api/* 요청을 server 로 넘긴다.
 *
 * 화면(vercel.app)과 server(cloudtype.app)는 주소가 달라 브라우저가 서버 쿠키를 보내지 못한다.
 * 그래서 토큰은 화면 쪽 httpOnly 쿠키에 두고, 여기서 Authorization 헤더로 바꿔 server 를 부른다.
 * 브라우저 자바스크립트는 토큰을 볼 수 없다.
 *
 * - POST /api/session/login   → server 로그인(loginPath), 토큰을 쿠키로 저장
 * - POST /api/session/logout  → server 로그아웃, 쿠키 삭제
 * - 그 밖의 /api/<경로>        → server /api/v1/<경로>. 401 이면 갱신 토큰으로 한 번 다시 시도
 */
export interface BffOptions {
  /** 쿠키 이름 앞부분. admin 은 lk_admin */
  cookie: string;
  /** 로그인에 쓸 server 경로 (/api/v1 뒤) */
  loginPath: string;
}

const ACCESS_MAX_AGE = 60 * 15;
const REFRESH_MAX_AGE = 60 * 60 * 24 * 30;

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

const apiBase = () => (process.env.API_URL || 'http://localhost:15080').replace(/\/$/, '');

export function createBff(opts: BffOptions) {
  const AT = `${opts.cookie}_at`;
  const RT = `${opts.cookie}_rt`;

  const setTokens = (res: NextResponse, t: Tokens) => {
    const base = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/',
    };
    res.cookies.set(AT, t.accessToken, { ...base, maxAge: ACCESS_MAX_AGE });
    res.cookies.set(RT, t.refreshToken, { ...base, maxAge: REFRESH_MAX_AGE });
  };

  const clearTokens = (res: NextResponse) => {
    res.cookies.delete(AT);
    res.cookies.delete(RT);
  };

  const forwardHeaders = (req: NextRequest, token?: string) => {
    const h: Record<string, string> = {};
    const ct = req.headers.get('content-type');
    if (ct) h['content-type'] = ct;
    const ua = req.headers.get('user-agent');
    if (ua) h['user-agent'] = ua;
    const ip = req.headers.get('x-forwarded-for');
    if (ip) h['x-forwarded-for'] = ip;
    if (token) h.authorization = `Bearer ${token}`;
    return h;
  };

  const toResponse = async (r: Response) =>
    new NextResponse(r.status === 204 ? null : await r.arrayBuffer(), {
      status: r.status,
      headers: { 'content-type': r.headers.get('content-type') ?? 'application/json' },
    });

  async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
    const { path } = await ctx.params;
    const joined = path.join('/');
    const jar = await cookies();

    if (joined === 'session/login' && req.method === 'POST') {
      const r = await fetch(`${apiBase()}/api/v1/${opts.loginPath}`, {
        method: 'POST',
        headers: forwardHeaders(req),
        body: await req.text(),
      });
      if (!r.ok) return toResponse(r);
      const res = NextResponse.json({ ok: true });
      setTokens(res, (await r.json()) as Tokens);
      return res;
    }

    if (joined === 'session/logout' && req.method === 'POST') {
      const rt = jar.get(RT)?.value;
      if (rt) {
        await fetch(`${apiBase()}/api/v1/auth/logout`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refreshToken: rt }),
        }).catch(() => undefined);
      }
      const res = new NextResponse(null, { status: 204 });
      clearTokens(res);
      return res;
    }

    const url = `${apiBase()}/api/v1/${joined}${req.nextUrl.search}`;
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer();
    const call = (token?: string) =>
      fetch(url, { method: req.method, headers: forwardHeaders(req, token), body });

    let r = await call(jar.get(AT)?.value);
    if (r.status !== 401) return toResponse(r);

    // 접근 토큰이 끝났으면 갱신 토큰으로 새로 받아 한 번만 다시 시도한다
    const rt = jar.get(RT)?.value;
    if (!rt) return toResponse(r);
    const rr = await fetch(`${apiBase()}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: forwardHeaders(req),
      body: JSON.stringify({ refreshToken: rt }),
    });
    if (!rr.ok) {
      const res = await toResponse(r);
      clearTokens(res);
      return res;
    }
    const tokens = (await rr.json()) as Tokens;
    r = await call(tokens.accessToken);
    const res = await toResponse(r);
    setTokens(res, tokens);
    return res;
  }

  return { GET: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle };
}

/** proxy.ts 에서 쓴다: 갱신 토큰 쿠키가 없으면 로그인 화면으로 */
export function hasSession(req: NextRequest, cookie: string) {
  return !!req.cookies.get(`${cookie}_rt`)?.value;
}
