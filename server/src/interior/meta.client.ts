/**
 * Meta 공식 API 로 인스타그램 · 스레드에 사진 게시물을 올린다. 여기는 받은 토큰으로 부르기만 한다.
 * 토큰은 연결 화면에서 OAuth 로 받은 것(ExternalAccount meta.oauth, meta-oauth.service)을 먼저 쓰고,
 * 없으면 예전 서버 환경변수(META_IG_USER_ID · META_IG_TOKEN, THREADS_USER_ID · THREADS_TOKEN)를 쓴다.
 * 사진은 Meta 가 가져갈 수 있는 공개 주소여야 해서 서명된 저장소 주소를 넘긴다.
 */

/** Instagram 로그인으로 받은 토큰 */
export const IG_API = 'https://graph.instagram.com/v21.0';
/** 통합 로그인(비즈니스용 Facebook 로그인) 토큰 · 예전 환경변수 토큰은 graph.facebook.com */
export const FB_API = 'https://graph.facebook.com/v21.0';
export const TH_API = 'https://graph.threads.net/v1.0';

/** OAuth 로 받아 저장해 둔 토큰 (라이트 MetaOauth 와 같은 모양) */
export interface MetaOauth {
  accessToken: string;
  userId: string;
  /** 앱 범위 사용자 번호 */
  appUserId?: string;
  /** 'fb': 통합 로그인(구성 ID). 없으면 Instagram 로그인 · 스레드 */
  via?: 'fb';
  username: string;
  savedAt: string;
  refreshedAt?: string;
  expiresAt?: string;
}

/** 게시에 쓸 계정: 주소 · 계정 번호 · 토큰 */
export interface MetaCred {
  base: string;
  userId: string;
  token: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Graph {
  id?: string;
  status_code?: string;
  status?: string;
  permalink?: string;
  error?: { message?: string };
  error_message?: string;
}

async function call(
  url: string,
  params: Record<string, string>,
  method: 'GET' | 'POST' = 'POST',
) {
  const qs = new URLSearchParams(params);
  const r = await fetch(method === 'GET' ? `${url}?${qs}` : url, {
    method,
    body: method === 'POST' ? qs : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const j = (await r.json().catch((): Graph => ({}))) as Graph;
  if (!r.ok || j.error)
    throw new Error(j.error?.message || `Meta 응답 ${r.status}`);
  return j;
}

/** OAuth · 토큰 교환용 GET (응답 JSON 그대로) */
export async function metaGet<T>(url: string, label: string): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  const j = (await r.json().catch(() => ({}))) as T & {
    error?: { message?: string } | string;
    error_message?: string;
  };
  if (!r.ok || j.error) {
    const e = j.error;
    throw new Error(
      `${label}: ${typeof e === 'string' ? e : (e?.message ?? j.error_message ?? `응답 ${r.status}`)}`,
    );
  }
  return j;
}

/** OAuth 코드 교환용 POST (form) */
export async function metaPostForm<T>(
  url: string,
  params: Record<string, string>,
  label: string,
): Promise<T> {
  const r = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(30_000),
  });
  const j = (await r.json().catch(() => ({}))) as T & {
    error?: { message?: string } | string;
    error_message?: string;
  };
  if (!r.ok || j.error) {
    const e = j.error;
    throw new Error(
      `${label}: ${typeof e === 'string' ? (j.error_message ?? e) : (e?.message ?? j.error_message ?? `응답 ${r.status}`)}`,
    );
  }
  return j;
}

/** 토큰이 만료 · 해지돼서 난 오류인지 (다시 연결해야 함) */
export const isTokenError = (msg: string) =>
  /OAuth|access token|session has (expired|been invalidated)|\b190\b|expired/i.test(
    msg,
  );

/** 만든 컨테이너가 준비될 때까지 (최대 약 60초) */
async function waitReady(
  base: string,
  id: string,
  token: string,
  field: 'status_code' | 'status',
) {
  for (let i = 0; i < 20; i++) {
    const j = await call(
      `${base}/${id}`,
      { fields: field, access_token: token },
      'GET',
    );
    const s = j[field];
    if (s === 'FINISHED' || s === 'PUBLISHED') return;
    if (s === 'ERROR' || s === 'EXPIRED')
      throw new Error(`사진 처리 실패 (${j.error_message ?? s})`);
    await sleep(3000);
  }
  throw new Error('사진 처리가 오래 걸려요. 잠시 뒤 다시 해 주세요.');
}

export async function postInstagram(
  c: MetaCred,
  imageUrls: string[],
  caption: string,
) {
  const { base, userId: user, token } = c;
  let creation: string;
  if (imageUrls.length === 1) {
    creation = (
      await call(`${base}/${user}/media`, {
        image_url: imageUrls[0],
        caption,
        access_token: token,
      })
    ).id!;
  } else {
    const children: string[] = [];
    for (const u of imageUrls)
      children.push(
        (
          await call(`${base}/${user}/media`, {
            image_url: u,
            is_carousel_item: 'true',
            access_token: token,
          })
        ).id!,
      );
    for (const ch of children) await waitReady(base, ch, token, 'status_code');
    creation = (
      await call(`${base}/${user}/media`, {
        media_type: 'CAROUSEL',
        children: children.join(','),
        caption,
        access_token: token,
      })
    ).id!;
  }
  await waitReady(base, creation, token, 'status_code');
  const pub = await call(`${base}/${user}/media_publish`, {
    creation_id: creation,
    access_token: token,
  });
  const p = await call(
    `${base}/${pub.id}`,
    { fields: 'permalink', access_token: token },
    'GET',
  ).catch((): Graph => ({}));
  return { id: pub.id!, permalink: p.permalink ?? null };
}

export async function postThreads(
  c: MetaCred,
  imageUrls: string[],
  text: string,
) {
  const { base, userId: user, token } = c;
  let creation: string;
  if (imageUrls.length === 1) {
    creation = (
      await call(`${base}/${user}/threads`, {
        media_type: 'IMAGE',
        image_url: imageUrls[0],
        text,
        access_token: token,
      })
    ).id!;
  } else {
    const children: string[] = [];
    for (const u of imageUrls)
      children.push(
        (
          await call(`${base}/${user}/threads`, {
            media_type: 'IMAGE',
            image_url: u,
            is_carousel_item: 'true',
            access_token: token,
          })
        ).id!,
      );
    for (const ch of children) await waitReady(base, ch, token, 'status');
    creation = (
      await call(`${base}/${user}/threads`, {
        media_type: 'CAROUSEL',
        children: children.join(','),
        text,
        access_token: token,
      })
    ).id!;
  }
  await waitReady(base, creation, token, 'status');
  const pub = await call(`${base}/${user}/threads_publish`, {
    creation_id: creation,
    access_token: token,
  });
  const p = await call(
    `${base}/${pub.id}`,
    { fields: 'permalink', access_token: token },
    'GET',
  ).catch((): Graph => ({}));
  return { id: pub.id!, permalink: p.permalink ?? null };
}

/** 연장할 때가 됐는지 (라이트 shouldRefresh 와 같음) */
export function shouldRefresh(
  o: {
    savedAt?: string;
    refreshedAt?: string;
    expiresAt?: string;
    via?: string;
  },
  now = Date.now(),
) {
  // 통합 로그인 시스템 사용자 토큰은 만료가 없다
  if (o.via === 'fb' && !o.expiresAt) return false;
  const since = Date.parse(o.refreshedAt ?? o.savedAt ?? '');
  if (Number.isFinite(since) && now - since < 86_400_000) return false;
  if (!Number.isFinite(since)) return true;
  const exp = Date.parse(o.expiresAt ?? '');
  if (Number.isFinite(exp) && exp - now < 14 * 86_400_000) return true;
  return now - since >= 7 * 86_400_000;
}
