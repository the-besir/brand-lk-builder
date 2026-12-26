/**
 * 현장 일정 모아 보기 · 현장 일정 달력 · 체크리스트 공용 상수.
 * 공정 목록 · 공휴일 · 보기 설정 기본값 · 복사 문구 기본값.
 */
import { PROJECT_COLORS, TRADES } from './interior';

/* ───────── 공휴일 ───────── */

/** 한국 공휴일 (2025 ~ 2028). 음력 명절 · 대체공휴일 · 선거일은 해마다 달라 표로 둔다 */
export const KR_HOLIDAYS: Record<string, string> = {
  '2025-01-01': '새해 첫날',
  '2025-01-27': '임시공휴일',
  '2025-01-28': '설 연휴',
  '2025-01-29': '설날',
  '2025-01-30': '설 연휴',
  '2025-03-01': '삼일절',
  '2025-03-03': '대체공휴일',
  '2025-05-05': '어린이날',
  '2025-05-06': '대체공휴일',
  '2025-06-03': '대통령 선거',
  '2025-06-06': '현충일',
  '2025-08-15': '광복절',
  '2025-10-03': '개천절',
  '2025-10-05': '추석 연휴',
  '2025-10-06': '추석',
  '2025-10-07': '추석 연휴',
  '2025-10-08': '대체공휴일',
  '2025-10-09': '한글날',
  '2025-12-25': '성탄절',
  '2026-01-01': '새해 첫날',
  '2026-02-16': '설 연휴',
  '2026-02-17': '설날',
  '2026-02-18': '설 연휴',
  '2026-03-01': '삼일절',
  '2026-03-02': '대체공휴일',
  '2026-05-05': '어린이날',
  '2026-05-24': '부처님오신날',
  '2026-05-25': '대체공휴일',
  '2026-06-03': '지방 선거',
  '2026-06-06': '현충일',
  '2026-08-15': '광복절',
  '2026-08-17': '대체공휴일',
  '2026-09-24': '추석 연휴',
  '2026-09-25': '추석',
  '2026-09-26': '추석 연휴',
  '2026-10-03': '개천절',
  '2026-10-05': '대체공휴일',
  '2026-10-09': '한글날',
  '2026-12-25': '성탄절',
  '2027-01-01': '새해 첫날',
  '2027-02-06': '설 연휴',
  '2027-02-07': '설날',
  '2027-02-08': '설 연휴',
  '2027-02-09': '대체공휴일',
  '2027-03-01': '삼일절',
  '2027-05-05': '어린이날',
  '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일',
  '2027-08-15': '광복절',
  '2027-08-16': '대체공휴일',
  '2027-09-14': '추석 연휴',
  '2027-09-15': '추석',
  '2027-09-16': '추석 연휴',
  '2027-10-03': '개천절',
  '2027-10-04': '대체공휴일',
  '2027-10-09': '한글날',
  '2027-10-11': '대체공휴일',
  '2027-12-25': '성탄절',
  '2027-12-27': '대체공휴일',
  '2028-01-01': '새해 첫날',
  '2028-01-26': '설 연휴',
  '2028-01-27': '설날',
  '2028-01-28': '설 연휴',
  '2028-03-01': '삼일절',
  '2028-04-12': '국회의원 선거',
  '2028-05-02': '부처님오신날',
  '2028-05-05': '어린이날',
  '2028-06-06': '현충일',
  '2028-08-15': '광복절',
  '2028-10-02': '추석 연휴',
  '2028-10-03': '추석',
  '2028-10-04': '추석 연휴',
  '2028-10-05': '대체공휴일',
  '2028-10-09': '한글날',
  '2028-12-25': '성탄절',
};
export const holidayName = (ymd: string): string | null => KR_HOLIDAYS[ymd.slice(0, 10)] ?? null;

/* ───────── 공정 ───────── */

export interface BoardTrade {
  /** 공정 이름 (일정의 trade 칸에 그대로 들어간다) */
  name: string;
  /** 휴대폰 칩처럼 좁은 곳에 쓰는 짧은 이름 */
  short?: string;
  /** 일정 글에서 이 낱말이 보이면 이 공정으로 맞춘다 */
  words?: string[];
  /** 도움말 */
  hint?: string;
  /** 꺼 두면 고르는 목록에서 빠진다 (이미 쓴 일정은 그대로) */
  off?: boolean;
  /** 회사가 더한 공정 */
  custom?: boolean;
  /** 입주민 안내문의 소음 정도 */
  noise?: NoiseKey;
}

export const NOISE = { HIGH: '강', MID: '중', LOW: '하', NONE: '없음' } as const;
export type NoiseKey = keyof typeof NOISE;
export const NOISE_KEYS = Object.keys(NOISE) as NoiseKey[];

/** 기본 공정 (시공 순). 견적 공종 14개(TRADES)는 이름이 같은 자리에 섞여 들어간다 */
export const BOARD_TRADES_BASE: BoardTrade[] = [
  { name: '행정·허가', short: '허가', words: ['허가', '신고', '동의서', '행위허가', '관리사무소'], hint: '공사 신고 · 동의서 · 관리사무소 접수', noise: 'NONE' },
  { name: '시작', words: ['시작', '착공', '보양', '자재반입', '자재 반입'], hint: '보양 · 자재 반입', noise: 'LOW' },
  { name: '가설·철거', short: '철거', words: ['철거', '가설', '해체', '뜯'], hint: '가설 · 철거 (견적 공종)', noise: 'HIGH' },
  { name: '기본공사', short: '기본', words: ['기본공사', '기초'], noise: 'MID' },
  { name: '양중·운반', short: '양중', words: ['양중', '사다리차', '운반', '소운반', '운송'], hint: '사다리차 · 운송 · 소운반', noise: 'MID' },
  { name: '확장', words: ['확장', '발코니'], hint: '발코니 확장 묶음', noise: 'HIGH' },
  { name: '폐기물', words: ['폐기물', '폐기', '반출'], noise: 'MID' },
  { name: '단열', words: ['단열', '아이소핑크', '이보드'], noise: 'MID' },
  { name: '방수', words: ['방수', '담수'], noise: 'LOW' },
  { name: '조적', words: ['조적', '벽돌'], noise: 'MID' },
  { name: '미장', words: ['미장', '몰탈', '레미탈'], noise: 'LOW' },
  { name: '설비', words: ['설비', '배관', '수전', '급수', '배수'], noise: 'HIGH' },
  { name: '보일러·난방', short: '난방', words: ['보일러', '난방', '분배기', '엑셀'], noise: 'MID' },
  { name: '덕트·환기', short: '환기', words: ['덕트', '환기', '전열교환기', '후드 배관'], noise: 'MID' },
  { name: '전기·조명', short: '전기', words: ['전기', '배선', '콘센트', '스위치', '분전반', '타공'], noise: 'MID' },
  { name: '조명기구', short: '조명', words: ['조명', '등기구', '매입등', '간접등'], noise: 'LOW' },
  { name: '도어락·인터폰', short: '도어락', words: ['도어락', '인터폰', '월패드'], noise: 'LOW' },
  { name: '통신', words: ['통신', '랜', '인터넷', '스피커'], noise: 'LOW' },
  { name: '가스', words: ['가스'], noise: 'LOW' },
  { name: '소방', words: ['소방', '스프링클러', '감지기'], noise: 'MID' },
  { name: '창호·중문', short: '창호', words: ['창호', '샷시', '샤시', '새시', '중문'], noise: 'HIGH' },
  { name: '목공', words: ['목공', '목수', '천장', '몰딩', '걸레받이', '문틀', '가벽'], noise: 'HIGH' },
  { name: '타일', words: ['타일', '졸리컷', '덧방'], noise: 'HIGH' },
  { name: '줄눈', words: ['줄눈', '메지'], noise: 'NONE' },
  { name: '욕실', words: ['욕실', '도기', '위생도기', '욕조', '샤워부스'], noise: 'MID' },
  { name: '금속', words: ['금속', '철물', '난간', '용접'], noise: 'HIGH' },
  { name: '유리·거울', short: '유리', words: ['유리', '거울', '파티션'], noise: 'LOW' },
  { name: '도배', words: ['도배', '벽지', '초배', '퍼티'], noise: 'NONE' },
  { name: '도장·필름', short: '도장', words: ['도장', '페인트', '필름', '탄성', '인테리어필름'], noise: 'LOW' },
  { name: '주방가구', short: '주방', words: ['주방', '싱크', '상판', '싱크대'], noise: 'MID' },
  { name: '맞춤가구', short: '가구', words: ['가구', '붙박이', '신발장', '수납장', '드레스룸'], noise: 'MID' },
  { name: '바닥', words: ['바닥', '마루', '장판', '강마루', '데코타일'], noise: 'MID' },
  { name: '시스템에어컨', short: '에어컨', words: ['에어컨', '시스템에어컨', '냉매'], noise: 'MID' },
  { name: '마무리', words: ['마무리', '실리콘', '점검', '보수', '마감 점검'], hint: '실리콘 · 점검 · 잔손', noise: 'LOW' },
  { name: '입주청소', short: '청소', words: ['청소', '입주청소', '준공청소'], noise: 'LOW' },
  { name: '기타·관리', short: '기타', words: ['기타', '관리', '회의', '미팅', '실측', '방문'], noise: 'NONE' },
];
/** 견적 공종이 빠지지 않았는지 (TRADES 14개는 모두 위 목록에 있다) */
export const BOARD_TRADES: BoardTrade[] = [
  ...BOARD_TRADES_BASE,
  ...TRADES.filter((t) => !BOARD_TRADES_BASE.some((b) => b.name === t)).map((name) => ({ name })),
];
export const FALLBACK_TRADE = '기타·관리';

/** 회사가 고친 목록(Setting)과 기본 목록을 합친다. 회사 목록의 순서가 먼저, 새로 생긴 기본 공정은 뒤에 붙는다 */
export function mergeTrades(saved: BoardTrade[] | null | undefined): BoardTrade[] {
  if (!saved?.length) return BOARD_TRADES;
  const base = new Map(BOARD_TRADES.map((t) => [t.name, t]));
  const out = saved.map((s) => ({ ...(base.get(s.name) ?? { custom: true }), ...s }));
  for (const b of BOARD_TRADES) if (!out.some((o) => o.name === b.name)) out.push(b);
  return out;
}

/** 일정 글에서 공정을 찾는다: 이름 → 짧은 이름 → 낱말 순, 긴 낱말이 이긴다 */
export function matchTrade(text: string, trades: BoardTrade[] = BOARD_TRADES): string {
  const t = text.replace(/\s+/g, '');
  let best: { name: string; len: number } | null = null;
  for (const tr of trades) {
    const cands = [tr.name, ...tr.name.split('·'), tr.short ?? '', ...(tr.words ?? [])];
    for (const w of cands) {
      const k = w.replace(/\s+/g, '');
      if (k && t.includes(k) && (!best || k.length > best.len)) best = { name: tr.name, len: k.length };
    }
  }
  return best?.name ?? FALLBACK_TRADE;
}

/** "10:30 타일", "1030 타일", "오후 2시 타일" 처럼 앞에 적은 시각을 떼어 낸다 */
export function splitTime(text: string): { time: string | null; text: string } {
  const s = text.trim();
  let m = /^(\d{1,2}):(\d{2})\s+(.+)$/.exec(s);
  if (m && Number(m[1]) < 24 && Number(m[2]) < 60) return { time: `${m[1]!.padStart(2, '0')}:${m[2]}`, text: m[3]! };
  m = /^(\d{2})(\d{2})\s+(.+)$/.exec(s);
  if (m && Number(m[1]) < 24 && Number(m[2]) < 60) return { time: `${m[1]}:${m[2]}`, text: m[3]! };
  m = /^(오전|오후)?\s*(\d{1,2})시\s*(반|\d{1,2}분)?\s+(.+)$/.exec(s);
  if (m) {
    let h = Number(m[2]);
    if (m[1] === '오후' && h < 12) h += 12;
    const min = m[3] === '반' ? 30 : m[3] ? Number(m[3].replace('분', '')) : 0;
    if (h < 24 && min < 60) return { time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, text: m[4]! };
  }
  return { time: null, text: s };
}

/* ───────── 색 ───────── */

/** 색 스타일 7가지. 색 번호(0~23)는 같고 바탕 · 글자 진하기만 달라진다 */
export const BOARD_COLOR_STYLES = { SOFT: '기본', SOLID: '선명', VIVID: '비비드', DEEP: '솔리드', BRIGHT: '밝은 솔리드', OPEN: '오픈컬러', RADIX: '라딕스' } as const;
export type BoardColorStyle = keyof typeof BOARD_COLOR_STYLES;
export const BOARD_COLOR_STYLE_KEYS = Object.keys(BOARD_COLOR_STYLES) as BoardColorStyle[];
/** 색을 따로 정하는 세 축: 현장 · 공정 · 팀 일정(수금 · A/S · 담당자 포함) */
export type BoardColorAxis = 'project' | 'trade' | 'team';
export const BOARD_TEXT_TONES = { AUTO: '권장', DARK: '검정', LIGHT: '흰색' } as const;
export type BoardTextTone = keyof typeof BOARD_TEXT_TONES;

/** 회사 공통 색 설정 (Setting board.colors) */
export interface BoardColors {
  /** 현장 축의 스타일 · 글씨색. 다른 축도 따로 정하지 않았으면 이 값을 쓴다 */
  style: BoardColorStyle;
  text: BoardTextTone;
  axes?: Partial<Record<'trade' | 'team', { style: BoardColorStyle; text: BoardTextTone }>>;
  /** 견적중 · 예정 현장 막대 모양 */
  quoting: 'FILL' | 'LINE';
  planned: 'FILL' | 'LINE';
  /** 공정 이름 → 색 번호 (PROJECT_COLORS) */
  trades: Record<string, number>;
  /** 직원 id → 색 번호 */
  users: Record<string, number>;
  /** 팀 일정 · 수금 · A/S 색 번호 */
  office: number;
  pay: number;
  as: number;
}
export const BOARD_COLORS_DEFAULT: BoardColors = {
  style: 'SOFT',
  text: 'AUTO',
  quoting: 'LINE',
  planned: 'LINE',
  trades: {},
  users: {},
  office: 7,
  pay: 4,
  as: 5,
};

const INK = '#12161c';
const PAPER = '#ffffff';
type ToneSet = Pick<BoardColors, 'style' | 'text'>;
/** 그 축의 스타일 · 글씨색 */
export const axisTone = (c: Pick<BoardColors, 'style' | 'text' | 'axes'>, axis: BoardColorAxis): ToneSet => (axis === 'project' ? { style: c.style, text: c.text } : (c.axes?.[axis] ?? { style: c.style, text: c.text }));

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
/** 0~360 · 0~1 · 0~1 → #rrggbb */
function hsl(h: number, s: number, l: number) {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
/** 24색의 색상(각도)과 채도 배율. 갈색은 채도를 낮춰 주황과 나눈다 */
const HUE: [number, number][] = [
  [354, 1], [24, 1], [44, 1], [70, 0.9], [115, 0.85], [160, 0.95],
  [190, 1], [212, 1], [238, 0.95], [270, 0.95], [322, 0.95], [22, 0.42],
];
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** 두 색의 밝기 대비 (1 ~ 21) */
export function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const clearer = (bg: string) => (contrast(bg, PAPER) >= contrast(bg, INK) ? PAPER : INK);

/** 색 번호 → 막대 바탕 · 글자 */
export function boardSwatch(idx: number, c: ToneSet = BOARD_COLORS_DEFAULT) {
  const n = PROJECT_COLORS.length;
  const i = ((idx % n) + n) % n;
  const p = PROJECT_COLORS[i]!;
  const [h, k] = HUE[i % 12]!;
  // 뒤쪽 12색은 같은 색상의 한 단계 진한 색이다
  const deep = i >= 12;
  let bg: string = p[0];
  let fg: string = p[1];
  if (c.style === 'SOLID') [bg, fg] = [p[1], PAPER];
  else if (c.style === 'VIVID') fg = clearer((bg = hsl(h, 0.86 * k, deep ? 0.42 : 0.54)));
  else if (c.style === 'DEEP') fg = clearer((bg = hsl(h, 0.52 * k, deep ? 0.27 : 0.36)));
  else if (c.style === 'BRIGHT') fg = clearer((bg = hsl(h, 0.78 * k, deep ? 0.66 : 0.77)));
  else if (c.style === 'OPEN') [bg, fg] = [hsl(h, 0.88 * k, deep ? 0.84 : 0.92), hsl(h, 0.72 * k, deep ? 0.22 : 0.27)];
  else if (c.style === 'RADIX') [bg, fg] = [hsl(h, 0.5 * k, deep ? 0.87 : 0.94), hsl(h, 0.42 * k, deep ? 0.21 : 0.25)];
  if (c.text === 'DARK') fg = INK;
  else if (c.text === 'LIGHT') fg = PAPER;
  return { bg, fg, line: p[1] };
}
/** 글씨가 흐리게 보이는 색이 24색 가운데 몇 개인지 (작은 글씨 기준 대비 4.5 미만) */
export const weakCount = (c: ToneSet) =>
  PROJECT_COLORS.filter((_, i) => {
    const s = boardSwatch(i, c);
    return contrast(s.bg, s.fg) < 4.5;
  }).length;

const hash = (s: string) => [...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
/** 공정 색 번호: 회사가 정한 값 → 목록 순서 */
export function tradeColorIdx(name: string, trades: BoardTrade[], colors?: Pick<BoardColors, 'trades'>) {
  const set = colors?.trades[name];
  if (set != null) return set;
  const i = trades.findIndex((t) => t.name === name);
  return i >= 0 ? (i * 5) % PROJECT_COLORS.length : hash(name) % PROJECT_COLORS.length;
}
export const userColorIdx = (userId: string, colors?: Pick<BoardColors, 'users'>) => colors?.users[userId] ?? hash(userId) % PROJECT_COLORS.length;
export const projectColorIdx = (p: { id: string; colorKey?: string | null }) =>
  (p.colorKey != null && /^\d+$/.test(p.colorKey) ? Number(p.colorKey) : hash(p.id)) % PROJECT_COLORS.length;

/* ───────── 보기 설정 (사람마다 · UserPref.data.board) ───────── */

export interface BoardPrefs {
  /** 표시할 현장 상태 */
  states: string[];
  /** 달력 글씨 크기 12 ~ 16 */
  font: number;
  /** 막대 색 기준 */
  colorBy: 'project' | 'owner';
  /** 이어지는 공정 한 줄로 */
  join: boolean;
  /** 이어진 막대 글씨 자리 */
  joinText: 'center' | 'start';
  /** 같은 현장은 같은 줄 */
  align: boolean;
  /** 막대 앞에 현장 이름 */
  showProject: boolean;
  /** 막대에 협력팀 · 직원 */
  showTags: boolean;
  /** 주 시작 요일 0 일 · 1 월 */
  weekStart: 0 | 1;
  /** 모아 보기: 오늘부터 5주 / 한 달 */
  span: 'today' | 'month';
  /** 목록: 오늘부터 2주 / 한 주 */
  listSpan: 'today' | 'week';
  /** 마지막에 본 탭 */
  tab: string;
  /** 저장해 둔 필터 */
  filter: BoardFilter | null;
  /** 현장 일정: 다른 현장 일정 같이 · 현장색 하나로 */
  others: boolean;
  mono: boolean;
  /** 타임라인: 현장 한 줄 / 계단 */
  timeline: 'line' | 'stairs';
  /** 타임라인 · 공정표의 현장 줄 순서 (현장 id). 없는 현장은 뒤에 착공일 순 */
  order: string[];
}
export interface BoardFilter {
  managers: string[]; // 직원 id · 'none'
  trades: string[];
  vendors: string[]; // 협력팀 id · 'none'
}
export const BOARD_PREFS_DEFAULT: BoardPrefs = {
  states: ['IN_PROGRESS'],
  font: 13,
  colorBy: 'project',
  join: true,
  joinText: 'center',
  align: true,
  showProject: false,
  showTags: false,
  weekStart: 0,
  span: 'today',
  listSpan: 'today',
  tab: 'calendar',
  filter: null,
  others: false,
  mono: false,
  timeline: 'stairs',
  order: [],
};
export const BOARD_FONT_MIN = 12;
export const BOARD_FONT_MAX = 16;

/* ───────── 일정 복사 문구 (회사 공통 · Setting board.copy) ───────── */

export const BOARD_COPY_ITEMS = {
  total: '총 공정일수 "(총 N일)"',
  address: '주소',
  area: '평수',
  door: '출입번호',
  manager: '현장 담당자',
  siteInfo: '현장 특이사항',
  honor: '받는 분 호칭 "○○님,"',
  link: '일정 모아보기 링크',
} as const;
export type BoardCopyItem = keyof typeof BOARD_COPY_ITEMS;
export interface BoardCopy {
  greeting: string;
  closing: string;
  items: BoardCopyItem[];
}
export const BOARD_COPY_DEFAULT: BoardCopy = {
  greeting: '안녕하세요, 일정 안내드려요.',
  closing: '일정이 어려우시면 미리 말씀 부탁드려요. 감사합니다.',
  items: ['total', 'address', 'door', 'manager', 'honor'],
};

/* ───────── 입주민 안내문 (회사 기본값 · Setting board.notice) ───────── */

export interface BoardNotice {
  greeting: string;
  /** 공정 이름 → 소음 정도 (없으면 공정 기본값) */
  noise: Record<string, NoiseKey>;
}
export const BOARD_NOTICE_DEFAULT: BoardNotice = {
  greeting:
    '안녕하세요. 아래 기간 동안 실내 공사를 진행해요. 공사 중 생기는 소음과 불편에 미리 양해를 구해요. 소음이 큰 작업은 낮 시간에만 하고, 공용 공간은 날마다 정리할게요.',
  noise: {},
};

/* ───────── 체크리스트 ───────── */

/** 연동 마감: 공정 일정의 첫날 · 마지막날 기준. DB 칸이 offset 하나뿐이라 마지막날 기준은 +10000 해서 넣는다 */
const END_BASE = 10000;
export const encodeDue = (offset: number, base: 'START' | 'END') => (base === 'END' ? offset + END_BASE : offset);
export const decodeDue = (v: number | null | undefined): { offset: number; base: 'START' | 'END' } | null =>
  v == null ? null : v > END_BASE / 2 ? { offset: v - END_BASE, base: 'END' } : { offset: v, base: 'START' };
export const CHECKLIST_SORTS = { DUE: '마감일순', MANUAL: '직접 정렬' } as const;
export type ChecklistSort = keyof typeof CHECKLIST_SORTS;
