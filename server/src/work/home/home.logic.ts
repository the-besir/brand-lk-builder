/** 홈 묶음의 순수 계산 (DB 없이 시험한다) */

export interface NoticeRow {
  id: string;
  active: boolean;
  startsOn: string | null;
  endsOn: string | null;
  createdAt: Date;
}

/** 지금 띠에 올릴 공지: 켜져 있고 기간 안이며 내가 닫지 않은 것 가운데 가장 최근 것 */
export function pickNotice<T extends NoticeRow>(
  rows: T[],
  dismissed: Set<string>,
  today: string,
): T | null {
  const live = rows
    .filter(
      (n) =>
        n.active &&
        !dismissed.has(n.id) &&
        (!n.startsOn || n.startsOn <= today) &&
        (!n.endsOn || today <= n.endsOn),
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return live[0] ?? null;
}

const METRO = /^(서울|부산|대구|인천|광주|대전|울산|세종)/;
const PROVINCE = /(도|특별자치도)$/;
const SHORT_PROVINCE = /^(경기|강원|충북|충남|전북|전남|경북|경남|제주)$/;

/**
 * 주소에서 날씨에 쓸 지역 이름. '전북 완주군 …' → '완주', '서울특별시 강남구' → '서울'.
 * 못 찾으면 '서울'
 */
export function regionOf(address: string | null | undefined): string {
  const words = (address ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '서울';
  const first = words[0];
  const metro = METRO.exec(first);
  if (metro) return metro[1];
  const rest =
    PROVINCE.test(first) || SHORT_PROVINCE.test(first) ? words.slice(1) : words;
  const city = rest.find((w) => /[시군]$/.test(w) && w.length >= 2);
  if (city) return city.slice(0, -1);
  return '서울';
}

/** 달마다 우리나라 평균 기온(°C, 대략). 진짜 날씨를 잇기 전까지 예시로 보여 준다 */
const MONTH_TEMP = [-2, 1, 6, 12, 18, 22, 25, 26, 21, 15, 7, 0];
export const exampleTemp = (isoDay: string) =>
  MONTH_TEMP[Number(isoDay.slice(5, 7)) - 1] ?? 15;

export type MaterialView = Record<string, { trade?: string; hidden?: boolean }>;

/** 마감재 보기 설정에 고른 것들의 공정 · 숨김을 덮어쓴다. 빈 값은 지운다 */
export function patchMaterials(
  cur: MaterialView,
  ids: string[],
  p: { trade?: string; hidden?: boolean },
): MaterialView {
  const next: MaterialView = { ...cur };
  for (const id of ids) {
    const v = { ...(next[id] ?? {}) };
    if (p.trade !== undefined) {
      const t = p.trade.trim();
      if (t) v.trade = t;
      else delete v.trade;
    }
    if (p.hidden !== undefined) {
      if (p.hidden) v.hidden = true;
      else delete v.hidden;
    }
    if (Object.keys(v).length) next[id] = v;
    else delete next[id];
  }
  return next;
}

/** 칸 이름이 겹치지 않게 앞의 것만 남긴다 */
export function uniqueGroups(groups: { name: string; states: string[] }[]) {
  const out: Record<string, string[]> = {};
  for (const g of groups) {
    const name = g.name.trim();
    if (!name || Object.hasOwn(out, name)) continue;
    out[name] = [...new Set(g.states)];
  }
  return out;
}

/** 사진 · PDF 를 읽어 품목으로 바꾸는 기능 자리 (AI 는 2단계). 지금은 늘 같은 예시를 준다 */
export const WAREHOUSE_EXAMPLE = [
  {
    name: '석고보드',
    brand: 'KCC',
    spec: '9.5T 900×1800',
    unit: '장',
    qty: 40,
    note: '',
  },
  { name: '각재', brand: '', spec: '30×30×3600', unit: '단', qty: 6, note: '' },
  {
    name: '실리콘',
    brand: '도우',
    spec: '백색',
    unit: '개',
    qty: 12,
    note: '욕실용',
  },
  { name: '타일 본드', brand: '', spec: '20kg', unit: '포', qty: 5, note: '' },
];
