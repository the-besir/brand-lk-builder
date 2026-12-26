/**
 * Meta 공식 API 로 인스타그램 · 스레드에 올리고(피드 · 릴스 · 스토리 · 스레드), 댓글을 읽고 답글을 단다.
 * 더비서 라이트 meta.client.ts 와 같은 동작. 여기는 받은 토큰으로 부르기만 한다.
 * 토큰은 연결 화면에서 OAuth 로 받은 것(ExternalAccount meta.oauth, meta-oauth.service)을 먼저 쓰고,
 * 없으면 예전 서버 환경변수(META_IG_USER_ID · META_IG_TOKEN, THREADS_USER_ID · THREADS_TOKEN)를 쓴다.
 * 사진 · 영상은 Meta 가 가져갈 수 있는 공개 주소여야 해서 서명된 저장소 주소를 넘긴다.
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
  /** 연결한 계정 이름 (@ 없이). 내 계정이 단 댓글을 거를 때 쓴다. 환경변수 토큰이면 없음 */
  username?: string;
}

export interface PubMedia {
  url: string;
  video: boolean;
}

export interface Published {
  id: string;
  url: string | null;
}

export interface MetaComment {
  id: string;
  text?: string;
  username?: string;
  timestamp?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 막 만든 컨테이너를 Meta 가 아직 못 찾을 때 나는 오류 */
const NOT_YET =
  /does not exist|cannot be loaded|not ready|Media ID is not available/i;

interface Graph {
  id?: string;
  error?: { message?: string } | string;
  error_message?: string;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
  const j = (await r.json().catch(() => ({}))) as T & Graph;
  if (!r.ok || j.error) {
    const e = j.error;
    throw new Error(
      `Meta: ${typeof e === 'string' ? (j.error_message ?? e) : (e?.message ?? j.error_message ?? `응답 ${r.status}`)}`,
    );
  }
  return j;
}

const get = <T>(url: string) => req<T>(url);

async function post(url: string, params: Record<string, string>) {
  const j = await req<Graph>(url, {
    method: 'POST',
    body: new URLSearchParams(params),
  });
  if (!j.id) throw new Error('Meta: 응답에 id 가 없어요');
  return j.id;
}

const tk = (c: MetaCred) => encodeURIComponent(c.token);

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

/** 컨테이너가 다 처리될 때까지 (영상은 몇 분) */
async function waitReady(
  url: string,
  field: 'status_code' | 'status',
  ms = 300_000,
) {
  const until = Date.now() + ms;
  const start = Date.now();
  for (;;) {
    let j: Record<string, string | undefined>;
    try {
      j = await get<Record<string, string | undefined>>(url);
    } catch (e) {
      if (Date.now() - start < 30_000 && NOT_YET.test((e as Error).message)) {
        await sleep(2000);
        continue;
      }
      throw e;
    }
    const st = j[field];
    if (!st || st === 'FINISHED' || st === 'PUBLISHED') return;
    if (st === 'ERROR' || st === 'EXPIRED')
      throw new Error(
        `미디어 처리 실패 (${st}${j.error_message ? `: ${j.error_message}` : ''})`,
      );
    if (Date.now() > until) throw new Error('미디어 처리가 너무 오래 걸려요');
    await sleep(5000);
  }
}

async function publishTh(c: MetaCred, creation: string) {
  for (let i = 0; ; i++) {
    try {
      return await post(`${c.base}/${c.userId}/threads_publish`, {
        creation_id: creation,
        access_token: c.token,
      });
    } catch (e) {
      if (i >= 2 || !NOT_YET.test((e as Error).message)) throw e;
      await sleep(3000 * (i + 1));
    }
  }
}

// ───────── 올리기

/** 인스타: 피드(사진 한 장 · 여러 장 · 영상) · 릴스(영상) · 스토리(사진이나 영상 한 개) */
export async function publishInstagram(
  c: MetaCred,
  kind: 'feed' | 'reel' | 'story',
  media: PubMedia[],
  caption: string,
): Promise<Published> {
  if (!media.length) throw new Error('인스타에는 사진 · 영상이 있어야 해요');
  const mk = async (p: Record<string, string>) => {
    const id = await post(`${c.base}/${c.userId}/media`, {
      ...p,
      access_token: c.token,
    });
    await waitReady(
      `${c.base}/${id}?fields=status_code&access_token=${tk(c)}`,
      'status_code',
    );
    return id;
  };
  const one = (m: PubMedia): Record<string, string> =>
    m.video ? { video_url: m.url } : { image_url: m.url };
  let creation: string;
  if (kind === 'reel') {
    const v = media.find((m) => m.video);
    if (!v) throw new Error('릴스는 영상이 있어야 해요');
    creation = await mk({ media_type: 'REELS', video_url: v.url, caption });
  } else if (kind === 'story') {
    creation = await mk({ media_type: 'STORIES', ...one(media[0]) });
  } else if (media.length === 1) {
    creation = await mk({
      ...(media[0].video ? { media_type: 'REELS' } : {}),
      ...one(media[0]),
      caption,
    });
  } else {
    const children: string[] = [];
    for (const m of media.slice(0, 10))
      children.push(
        await mk({
          is_carousel_item: 'true',
          ...(m.video ? { media_type: 'VIDEO' } : {}),
          ...one(m),
        }),
      );
    creation = await mk({
      media_type: 'CAROUSEL',
      children: children.join(','),
      caption,
    });
  }
  const id = await post(`${c.base}/${c.userId}/media_publish`, {
    creation_id: creation,
    access_token: c.token,
  });
  const p = await get<{ permalink?: string }>(
    `${c.base}/${id}?fields=permalink&access_token=${tk(c)}`,
  ).catch(() => ({ permalink: undefined }));
  return { id, url: p.permalink ?? null };
}

/** 스레드: 글만 · 사진(영상) 한 개 · 여러 개 */
export async function publishThreads(
  c: MetaCred,
  media: PubMedia[],
  text: string,
): Promise<Published> {
  const mk = async (p: Record<string, string>) => {
    const id = await post(`${c.base}/${c.userId}/threads`, {
      ...p,
      access_token: c.token,
    });
    await waitReady(
      `${c.base}/${id}?fields=status,error_message&access_token=${tk(c)}`,
      'status',
    );
    return id;
  };
  const one = (m: PubMedia): Record<string, string> =>
    m.video
      ? { media_type: 'VIDEO', video_url: m.url }
      : { media_type: 'IMAGE', image_url: m.url };
  const txt = text.slice(0, 500);
  let creation: string;
  if (!media.length) creation = await mk({ media_type: 'TEXT', text: txt });
  else if (media.length === 1)
    creation = await mk({ ...one(media[0]), text: txt });
  else {
    const children: string[] = [];
    for (const m of media.slice(0, 10))
      children.push(await mk({ ...one(m), is_carousel_item: 'true' }));
    creation = await mk({
      media_type: 'CAROUSEL',
      children: children.join(','),
      text: txt,
    });
  }
  const id = await publishTh(c, creation);
  const p = await get<{ permalink?: string }>(
    `${c.base}/${id}?fields=permalink&access_token=${tk(c)}`,
  ).catch(() => ({ permalink: undefined }));
  return { id, url: p.permalink ?? null };
}

// ───────── 답글

export function replyInstagram(
  c: MetaCred,
  commentId: string,
  message: string,
) {
  return post(`${c.base}/${encodeURIComponent(commentId)}/replies`, {
    message,
    access_token: c.token,
  });
}

export async function replyThreads(
  c: MetaCred,
  replyToId: string,
  text: string,
) {
  const id = await post(`${c.base}/${c.userId}/threads`, {
    media_type: 'TEXT',
    text: text.slice(0, 500),
    reply_to_id: replyToId,
    access_token: c.token,
  });
  await waitReady(
    `${c.base}/${id}?fields=status,error_message&access_token=${tk(c)}`,
    'status',
    120_000,
  );
  return publishTh(c, id);
}

// ───────── 읽기

/** 인스타 최근 게시물 */
export async function igRecent(c: MetaCred, limit = 10) {
  const j = await get<{
    data?: {
      id: string;
      caption?: string;
      permalink?: string;
      media_url?: string;
      thumbnail_url?: string;
      comments_count?: number;
      timestamp?: string;
    }[];
  }>(
    `${c.base}/${c.userId}/media?fields=id,caption,permalink,media_url,thumbnail_url,comments_count,timestamp&limit=${limit}&access_token=${tk(c)}`,
  );
  return j.data ?? [];
}

export async function igComments(c: MetaCred, mediaId: string) {
  const j = await get<{ data?: MetaComment[] }>(
    `${c.base}/${mediaId}/comments?fields=id,text,username,timestamp&limit=50&access_token=${tk(c)}`,
  );
  return j.data ?? [];
}

/** 스레드 최근 글 */
export async function thRecent(c: MetaCred, limit = 10) {
  const j = await get<{
    data?: {
      id: string;
      text?: string;
      permalink?: string;
      media_url?: string;
      thumbnail_url?: string;
      timestamp?: string;
    }[];
  }>(
    `${c.base}/${c.userId}/threads?fields=id,text,permalink,media_url,thumbnail_url,timestamp&limit=${limit}&access_token=${tk(c)}`,
  );
  return j.data ?? [];
}

export async function thReplies(c: MetaCred, postId: string) {
  const j = await get<{ data?: MetaComment[] }>(
    `${c.base}/${postId}/replies?fields=id,text,username,timestamp&access_token=${tk(c)}`,
  );
  return j.data ?? [];
}

/** 내 계정이 그 댓글에 이미 단 답글 본문 (앱에서 직접 단 경우). 없으면 null */
export async function ownReply(c: MetaCred, commentId: string) {
  const j = await get<{ data?: MetaComment[] }>(
    `${c.base}/${encodeURIComponent(commentId)}/replies?fields=id,text,username&access_token=${tk(c)}`,
  );
  const me = (c.username ?? '').toLowerCase();
  if (!me) return null;
  const r = (j.data ?? []).find((x) => (x.username ?? '').toLowerCase() === me);
  return r ? (r.text ?? '') : null;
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
