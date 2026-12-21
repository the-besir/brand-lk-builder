/**
 * Meta 공식 API 로 인스타그램 · 스레드에 사진 게시물을 올린다. 토큰은 서버 환경변수에만 둔다.
 * - 인스타: META_IG_USER_ID, META_IG_TOKEN (Instagram 비즈니스 계정, graph.facebook.com)
 * - 스레드: THREADS_USER_ID, THREADS_TOKEN (graph.threads.net)
 * META_GRAPH_URL · THREADS_GRAPH_URL 은 시험용으로 바꿀 때만.
 * 사진은 Meta 가 가져갈 수 있는 공개 주소여야 해서 서명된 저장소 주소를 넘긴다.
 */
const IG = () =>
  (process.env.META_GRAPH_URL || 'https://graph.facebook.com/v21.0').replace(
    /\/$/,
    '',
  );
const TH = () =>
  (process.env.THREADS_GRAPH_URL || 'https://graph.threads.net/v1.0').replace(
    /\/$/,
    '',
  );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const metaReady = () => ({
  instagram: !!(process.env.META_IG_USER_ID && process.env.META_IG_TOKEN),
  threads: !!(process.env.THREADS_USER_ID && process.env.THREADS_TOKEN),
});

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

export async function postInstagram(imageUrls: string[], caption: string) {
  const user = process.env.META_IG_USER_ID!;
  const token = process.env.META_IG_TOKEN!;
  const base = IG();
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
    for (const c of children) await waitReady(base, c, token, 'status_code');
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

export async function postThreads(imageUrls: string[], text: string) {
  const user = process.env.THREADS_USER_ID!;
  const token = process.env.THREADS_TOKEN!;
  const base = TH();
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
    for (const c of children) await waitReady(base, c, token, 'status');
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
