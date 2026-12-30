import type { PrismaService } from '../prisma/prisma.service';

/**
 * 네이버 부동산 결과 기억 (Setting 에 둔다).
 * 맥미니 수집기가 일을 끝내면(CollectorService.done) 바로 기억하고, 화면 · 미리 찾기가 꺼내 쓴다.
 */
export const LAND_KIND = 'naver.land-plan';
const DAY_MS = 86_400_000;
/** 단지 번호 → 평형 · 평면도는 30일, 검색어 → 단지 목록은 7일 */
export const LAND_KEEP = { c: 30 * DAY_MS, q: 7 * DAY_MS } as const;

export interface LandPyeong {
  name: string;
  supplyM2: number | null;
  exclusiveM2: number | null;
  exclusivePyeong: number | null;
  planUrl: string | null;
}

export interface LandView {
  status: string;
  error: string | null;
  complexes: unknown[];
  complex: unknown;
  pyeongs: (LandPyeong & { remembered?: boolean })[];
  /** 기억해 둔 결과를 바로 준 것 */
  remembered?: boolean;
}

export interface LandParams {
  query?: string;
  complexNo?: string;
}

/** 검색어 다듬기: 띄어쓰기 · 대소문자 무시 */
export const landNorm = (q: string) =>
  q.replace(/\s+/g, '').toLowerCase().slice(0, 60);

export const landKey = (d: {
  query?: string | null;
  complexNo?: string | null;
}) =>
  d.complexNo
    ? `land.cache.c.${d.complexNo}`
    : `land.cache.q.${landNorm(d.query ?? '')}`;

/** 수집기 결과(Job.result) → 화면 모양 */
export function landView(
  status: string,
  error: string | null,
  result: unknown,
): LandView {
  const r: {
    complexes?: unknown;
    complex?: unknown;
    pyeongs?: unknown;
  } | null = result && typeof result === 'object' ? result : null;
  return {
    status,
    error,
    complexes: Array.isArray(r?.complexes) ? r.complexes.slice(0, 30) : [],
    complex: r?.complex ?? null,
    pyeongs: Array.isArray(r?.pyeongs)
      ? (r.pyeongs as LandPyeong[]).slice(0, 40)
      : [],
  };
}

/** 기억해 둔 부동산 결과 (기간이 지났으면 없음) */
export async function landCached(
  prisma: PrismaService,
  params: LandParams,
): Promise<LandView | null> {
  const row = await prisma.setting.findUnique({
    where: { key: landKey(params) },
  });
  const v = row?.value as { at?: number; view?: LandView } | undefined;
  const keep = params.complexNo ? LAND_KEEP.c : LAND_KEEP.q;
  if (!v?.view || !v.at || Date.now() - v.at > keep) return null;
  return v.view;
}

/** 찾은 것이 있을 때만 기억한다. 단지가 하나라 평형까지 받았으면 단지 번호로도 */
export async function landRemember(
  prisma: PrismaService,
  params: LandParams,
  view: LandView,
) {
  if (!view.complexes.length && !view.pyeongs.length) return;
  const v: LandView = {
    ...view,
    remembered: undefined,
    pyeongs: view.pyeongs.map((p) => ({ ...p, remembered: undefined })),
  };
  const put = (key: string, val: LandView) =>
    prisma.setting.upsert({
      where: { key },
      create: { key, value: { at: Date.now(), view: val } as never },
      update: { value: { at: Date.now(), view: val } as never },
    });
  await put(landKey(params), v);
  const no = (v.complex as { no?: string } | null)?.no;
  if (!params.complexNo && no && /^\d{1,12}$/.test(no) && v.pyeongs.length)
    await put(landKey({ complexNo: no }), { ...v, complexes: [] });
}

/**
 * 단지가 여럿일 때 수집기가 앞의 몇 단지 평형까지 같이 준 것(result.extra)을 단지 번호로 기억한다.
 * 그러면 목록에서 그 단지를 고를 때 수집기를 다시 기다리지 않는다.
 */
export async function landRememberExtra(
  prisma: PrismaService,
  result: unknown,
) {
  const extra = (result as { extra?: unknown } | null)?.extra;
  if (!Array.isArray(extra)) return 0;
  let n = 0;
  for (const x of extra.slice(0, 5)) {
    const v = landView('DONE', null, x);
    const no = (v.complex as { no?: unknown } | null)?.no;
    if (typeof no !== 'string' || !/^\d{1,12}$/.test(no) || !v.pyeongs.length)
      continue;
    await landRemember(prisma, { complexNo: no }, { ...v, complexes: [] });
    n++;
  }
  return n;
}
