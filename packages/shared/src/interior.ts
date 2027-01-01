/**
 * 영업 · 시공 공용 상수. server prisma 의 enum(interior.prisma)과 키가 같다.
 * 흐름은 명세 "업무 규칙 > 상태 흐름": 문의(Lead) → 계약 전환 → 현장(Project).
 */

/** 문의 상태. 신규문의 → 상담예약 → 실측 → 견적발송 → 계약 / 보류 */
export const LEAD_STATUS = {
  NEW: '신규 문의',
  APPOINTMENT: '상담 예약',
  SURVEY: '실측',
  QUOTED: '견적 발송',
  CONTRACTED: '계약',
  ON_HOLD: '보류',
} as const;
export type LeadStatusKey = keyof typeof LEAD_STATUS;
export const LEAD_STATUS_KEYS = Object.keys(LEAD_STATUS) as LeadStatusKey[];

/**
 * 현장 상태. 화면에는 여섯 가지(PROJECT_STATES)로만 보인다.
 * 계약 · 착공 · A/S 는 계약 · 준공 흐름이 안에서 쓰는 값이라 남겨 두고, 보일 때는 예정 · 진행중 · 완료로 묶는다.
 */
export const PROJECT_STATUS = {
  QUOTING: '견적중',
  CONTRACTED: '예정',
  STARTED: '진행중',
  IN_PROGRESS: '진행중',
  HALTED: '중단',
  ON_HOLD: '상담중',
  COMPLETED: '완료',
  AFTER_SERVICE: '완료',
} as const;
export type ProjectStatusKey = keyof typeof PROJECT_STATUS;
export const PROJECT_STATUS_KEYS = Object.keys(PROJECT_STATUS) as ProjectStatusKey[];

/** 화면에 보이는 현장 상태 여섯 가지. write: 이 상태로 바꿀 때 저장하는 값, keys: 이 상태로 묶여 보이는 값 */
export const PROJECT_STATES = {
  QUOTING: { label: '견적중', write: 'QUOTING', keys: ['QUOTING'] },
  PLANNED: { label: '예정', write: 'CONTRACTED', keys: ['CONTRACTED'] },
  IN_PROGRESS: { label: '진행중', write: 'IN_PROGRESS', keys: ['STARTED', 'IN_PROGRESS'] },
  HALTED: { label: '중단', write: 'HALTED', keys: ['HALTED'] },
  ON_HOLD: { label: '상담중', write: 'ON_HOLD', keys: ['ON_HOLD'] },
  COMPLETED: { label: '완료', write: 'COMPLETED', keys: ['COMPLETED', 'AFTER_SERVICE'] },
} as const satisfies Record<string, { label: string; write: ProjectStatusKey; keys: readonly ProjectStatusKey[] }>;
export type ProjectStateKey = keyof typeof PROJECT_STATES;
export const PROJECT_STATE_KEYS = Object.keys(PROJECT_STATES) as ProjectStateKey[];
export const projectState = (s: ProjectStatusKey): ProjectStateKey =>
  PROJECT_STATE_KEYS.find((k) => (PROJECT_STATES[k].keys as readonly string[]).includes(s)) ?? 'IN_PROGRESS';

/** 현장 캘린더 색 24가지. 막대 바탕(bg)과 글자(fg). 현장에 colorKey 가 없으면 id 로 하나를 고른다 */
export const PROJECT_COLORS = [
  ['#fde2e4', '#7a2a33'], ['#fbe4d5', '#7a4420'], ['#fdf0c8', '#6b5310'], ['#eef3c9', '#55611a'],
  ['#dcf0d3', '#2f5d2a'], ['#d2f0e4', '#1f5f4a'], ['#d3eef2', '#1d5a66'], ['#d7e8fb', '#234f80'],
  ['#dfe0fb', '#3a3d8a'], ['#ebdcf8', '#5b3485'], ['#f8dcee', '#7d2c62'], ['#f1e3da', '#6b4a36'],
  ['#f9c9cf', '#7a2a33'], ['#f7cfae', '#7a4420'], ['#f6e08f', '#6b5310'], ['#dbe58f', '#55611a'],
  ['#b9e0a8', '#234720'], ['#a6e0c9', '#1f5f4a'], ['#a8dde6', '#1d5a66'], ['#b0d0f5', '#234f80'],
  ['#c1c3f5', '#3a3d8a'], ['#d6b9ef', '#5b3485'], ['#efb9da', '#7d2c62'], ['#e3ccbc', '#6b4a36'],
] as const;
export const projectColor = (p: { id: string; colorKey?: string | null }) => {
  const k = p.colorKey != null && /^\d+$/.test(p.colorKey) ? Number(p.colorKey) : [...p.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const c = PROJECT_COLORS[k % PROJECT_COLORS.length]!;
  return { key: k % PROJECT_COLORS.length, bg: c[0], fg: c[1] };
};

/** 메모 태그 */
export const MEMO_TAGS = ['공사내용', '현장환경', '자재발주', '피드백', '진행상황', '기타'] as const;
/** 지출 종류 */
export const EXPENSE_KINDS = ['자재', '인건', '외주', '경비'] as const;
/** 직급 */
export const ORG_ROLES = { OWNER: '대표', GM: '총괄매니저', LEAD: '팀장', MEMBER: '팀원' } as const;
export type OrgRoleKey = keyof typeof ORG_ROLES;
/** 사무실 일정 태그 (연차 · 반차 · 반반차는 연차에서 빠진다) */
export const OFFICE_TAGS = ['미팅', '연차', '반차', '반반차', '출장'] as const;
export const LEAVE_DAYS: Record<string, number> = { 연차: 1, 반차: 0.5, 반반차: 0.25 };

/**
 * 문의 유입 채널 (기존 ERP CH_SRC).
 * 2026-12-29 리틀리 · 네이버 플레이스 · 네이버 톡톡은 쓰지 않아 뺐다(RETIRED_LEAD_SOURCES). 리틀리는 2026-12-30 구글 시트 연동으로 되살렸다.
 * 그 채널로 이미 들어온 문의 · 광고비는 지우지 않고, 마케팅 대시보드에서는 '기타'로 묶는다.
 */
export const LEAD_SOURCES = ['홈페이지', '리틀리', '인스타그램', '스레드', '카카오 채널', '오늘의집', '전화', '소개', '기타'] as const;

/** 예전에 쓰던 유입 채널. 새로 고를 수는 없고, 이미 적힌 문의 · 광고비를 보이고 지우는 데만 쓴다 */
export const RETIRED_LEAD_SOURCES = ['네이버 플레이스', '네이버 톡톡'] as const;

/** 손님 상담 기록 종류. SCHEDULE 은 날짜가 있는 할 일(방문 상담 · 실측 약속 등) */
export const LEAD_LOG_KIND = {
  NOTE: '메모',
  CALL: '전화',
  VISIT: '방문 상담',
  SURVEY: '실측',
  MESSAGE: '문자 · 카톡',
  SCHEDULE: '일정',
} as const;
export type LeadLogKindKey = keyof typeof LEAD_LOG_KIND;

/**
 * 공개 문의 폼 링크의 채널 코드 (?ch=). 링크마다 코드를 달리 붙여 어디서 왔는지 남긴다.
 * 모르는 코드나 코드가 없으면 '홈페이지'. 뺀 채널의 옛 링크(place · talk)로 들어오면 '기타'.
 */
export const INQUIRY_CHANNELS = {
  home: '홈페이지',
  litly: '리틀리',
  insta: '인스타그램',
  threads: '스레드',
  kakao: '카카오 채널',
  ohou: '오늘의집',
  etc: '기타',
} as const satisfies Record<string, (typeof LEAD_SOURCES)[number]>;
export type InquiryChannelKey = keyof typeof INQUIRY_CHANNELS;
/** 뺀 채널의 문의 폼 링크 코드. 이미 붙여 둔 링크가 남아 있을 수 있다 */
export const RETIRED_INQUIRY_CHANNELS = ['place', 'talk'] as const;
export const inquirySource = (ch: string | null | undefined) =>
  ch && ch in INQUIRY_CHANNELS
    ? INQUIRY_CHANNELS[ch as InquiryChannelKey]
    : ch && (RETIRED_INQUIRY_CHANNELS as readonly string[]).includes(ch)
      ? INQUIRY_CHANNELS.etc
      : INQUIRY_CHANNELS.home;
/** 공개 문의 폼에서 고르는 공사 범위 */
export const INQUIRY_SCOPES = ['전체 리모델링', '부분 공사', '욕실', '주방', '도배 · 바닥', '상가 · 사무실', '기타'] as const;

/** 문의 폼의 희망 시기 */
export const DESIRED_TIMING = ['1개월 이내', '1~3개월', '3개월 이후', '미정'] as const;

/** 견적 상태. 작성중 → 발송 → 계약. 버전 복사본은 작성중으로 시작 */
export const ESTIMATE_STATUS = {
  DRAFT: '작성중',
  SENT: '발송',
  CONTRACTED: '계약',
} as const;
export type EstimateStatusKey = keyof typeof ESTIMATE_STATUS;
export const ESTIMATE_STATUS_KEYS = Object.keys(ESTIMATE_STATUS) as EstimateStatusKey[];

/** 공종 14개 (기존 ERP, 명세 "계산 규칙") */
export const TRADES = [
  '가설·철거',
  '설비',
  '전기·조명',
  '목공',
  '도장·필름',
  '타일',
  '욕실',
  '도배',
  '바닥',
  '주방가구',
  '맞춤가구',
  '창호·중문',
  '조명기구',
  '기타·관리',
] as const;

/** 견적서 공간 (자주 쓰는 것. 직접 적어도 된다). '공통' 은 집 전체에 걸친 항목(철거 · 설비 · 관리비 등) */
export const ESTIMATE_SPACES = [
  '공통',
  '현관',
  '거실',
  '주방',
  '안방',
  '작은방1',
  '작은방2',
  '드레스룸',
  '욕실1',
  '욕실2',
  '발코니',
] as const;

/** 견적서 단위 */
export const ESTIMATE_UNITS = ['식', '㎡', '평', 'm', '개', '세트', 'EA', '롤', '박스', '일', '인'] as const;

export const ESTIMATE_VAT_RATE = 0.1;
export const ESTIMATE_VALID_DAYS = 30;

/**
 * 회사 정보 · 견적 문구 (설정 > 회사 정보). 견적서 · 마감재 확인서 인쇄와 고객 페이지 결제 일정에 쓴다.
 * Setting 'company.profile' 에 두고, 비어 있는 칸은 기본값으로 채운다. 계좌는 손님 입금용이라 비밀이 아니다.
 */
export interface CompanyProfile {
  name: string;
  sub: string;
  ceo: string;
  bizNo: string;
  address: string;
  phone: string;
  email: string;
  bank: string;
  account: string;
  holder: string;
  /** 견적 유효 기간(일) */
  validDays: number;
  /** 견적서 비고 기본 문구, 한 줄에 하나 */
  estimateNotes: string;
  /** 공사 계약서 조항, 한 줄에 한 조. '제목: 내용' 이면 제n조 (제목) 로 찍는다 */
  contractTerms: string;
  /** 네이버 플레이스 리뷰 쓰기 주소. 만족도 4점 이상 손님에게 안내 */
  reviewUrl: string;
}

/** 계약 조항 기본값. 예시라 회사가 자기 조건으로 고쳐 쓴다(설정 > 회사 정보 · 견적 문구) */
export const CONTRACT_TERMS_DEFAULT = [
  '공사 범위: 공사 내용은 계약 견적서에 적힌 대로 하며, 견적서에 없는 공사는 추가 공사로 따로 정한다.',
  '공사 대금: 발주자는 아래 지급 일정에 따라 공사 대금을 시공자가 정한 계좌로 입금한다.',
  '공사 기간: 시공자는 정한 기간 안에 공사를 마친다. 천재지변이나 발주자 사정 등 시공자 책임이 아닌 이유로 늦어지면 그만큼 기간을 늘린다.',
  '변경 · 추가 공사: 공사 내용이나 자재를 바꾸거나 더할 때는 서로 합의해 문서(문자 포함)로 남기고 금액과 기간을 다시 정한다.',
  '자재: 마감재는 마감재 확인서로 정하며, 확정 뒤 바꾸면 반품 · 재주문 비용과 기간이 늘어날 수 있다.',
  '하자 보증: 준공일로부터 1년(설비 · 방수 2년) 동안 시공 하자를 무상으로 고친다. 사용 잘못 · 자연 마모 · 발주자가 따로 들인 자재는 제외한다.',
  '계약 해지: 한쪽이 계약을 지키지 않으면 상대방은 서면으로 바로잡기를 요구하고, 7일 안에 바로잡지 않으면 계약을 해지할 수 있다. 이미 시공한 부분과 들인 자재 대금은 정산한다.',
  '분쟁: 이 계약에 없는 사항은 서로 협의해 정하고, 협의가 안 되면 민법과 관례에 따른다.',
].join('\n');

const KO_DIGIT = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const KO_SMALL = ['', '십', '백', '천'];
const KO_BIG = ['', '만', '억', '조'];
/** 금액 한글: 11330000 → '일천일백삼십삼만' (계약서 '금 ○○원정') */
export function wonInKorean(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return '영';
  let out = '';
  for (let g = 0; n > 0; g++, n = Math.floor(n / 10000)) {
    const chunk = n % 10000;
    if (!chunk) continue;
    let s = '';
    for (let i = 3; i >= 0; i--) {
      const d = Math.floor(chunk / 10 ** i) % 10;
      if (d) s += KO_DIGIT[d] + KO_SMALL[i];
    }
    out = s + KO_BIG[g] + out;
  }
  return out;
}

export const COMPANY_DEFAULT: CompanyProfile = {
  name: '(주)엘케이빌더',
  sub: '인테리어 · 리모델링',
  ceo: '',
  bizNo: '',
  address: '',
  phone: '',
  email: '',
  bank: '',
  account: '',
  holder: '',
  validDays: ESTIMATE_VALID_DAYS,
  estimateNotes: '하자 보증: 준공일로부터 1년 (설비 · 방수 2년).\n현장 여건 · 자재 변경에 따라 금액이 달라질 수 있습니다.',
  contractTerms: CONTRACT_TERMS_DEFAULT,
  reviewUrl: '',
};

/** 입금 계좌 한 줄. 은행 · 번호가 없으면 빈 문자열 */
export const companyAccountLine = (c: Pick<CompanyProfile, 'bank' | 'account' | 'holder'>) =>
  c.bank && c.account ? `${c.bank} ${c.account}${c.holder ? ` (${c.holder})` : ''}` : '';

export interface EstimateLine {
  qty: number;
  price: number;
  /** 원가 단가. 원가 열람 권한이 없으면 서버가 빼고 준다 */
  cost?: number;
}

/** 줄 금액 (원 단위 반올림) */
export const lineAmount = (l: Pick<EstimateLine, 'qty' | 'price'>) => Math.round(l.qty * l.price);

/**
 * 견적 합계. 공급가 = Σ(수량×단가) × (1 − 할인%), VAT 10%, 이익 = 공급가 − Σ(수량×원가).
 * 서버(목록 합계 · 계약 전환)와 콘솔(편집 화면 · 인쇄)이 같은 값을 내도록 여기 하나만 쓴다.
 */
export function estimateTotals(items: EstimateLine[], discountPct = 0, x: { vatIn?: boolean; cut?: number } = {}) {
  const sale = items.reduce((s, l) => s + lineAmount(l), 0);
  const discount = Math.round((sale * discountPct) / 100);
  // 단수 조정은 남은 금액보다 많이 깎지 않는다
  const cut = Math.min(Math.max(0, Math.round(x.cut ?? 0)), sale - discount);
  const net = sale - discount - cut;
  // 부가세 포함 단가면 합계에서 부가세를 떼어 낸다
  const supply = x.vatIn ? Math.round(net / (1 + ESTIMATE_VAT_RATE)) : net;
  const vat = x.vatIn ? net - supply : Math.round(supply * ESTIMATE_VAT_RATE);
  const total = supply + vat;
  const hasCost = items.every((l) => l.cost !== undefined);
  const cost = hasCost ? items.reduce((s, l) => s + Math.round(l.qty * (l.cost ?? 0)), 0) : null;
  const profit = cost === null ? null : supply - cost;
  const margin = profit === null || supply === 0 ? null : profit / supply;
  return { sale, discount, cut, supply, vat, total, cost, profit, margin };
}
export type EstimateTotals = ReturnType<typeof estimateTotals>;

/**
 * 수금 일정 기본값 (명세 "계산 규칙", 확인됨): 계약금 10% · 착공금 30% · 중도금 30% · 잔금 30%, 금액은 VAT 포함.
 * 예정일 규칙: 계약일 / 착공일 / 공사 중간(공정표가 붙으면 6번째 공정 시작일로 바꾼다) / 준공 + 3일.
 * 현장마다 비율 · 날짜를 고칠 수 있다.
 */
export const DUE_RULE = {
  CONTRACT: '계약일',
  START: '착공일',
  MID: '6번째 공정 시작 (공정표 없으면 공사 중간)',
  END_PLUS_3: '준공 + 3일',
} as const;
export type DueRuleKey = keyof typeof DUE_RULE;

export const PAYMENT_DEFAULT_SCHEDULE: { label: string; ratio: number; rule: DueRuleKey }[] = [
  { label: '계약금', ratio: 10, rule: 'CONTRACT' },
  { label: '착공금', ratio: 30, rule: 'START' },
  { label: '중도금', ratio: 30, rule: 'MID' },
  { label: '잔금', ratio: 30, rule: 'END_PLUS_3' },
];

export const PAYMENT_METHODS = ['계좌이체', '카드', '현금', '기타'] as const;

/** 비율대로 나누기. 천 원 단위로 자르고 남는 돈은 마지막 회차에 */
export function splitByRatio(total: number, ratios: number[]) {
  const sum = ratios.reduce((a, r) => a + r, 0) || 1;
  const out = ratios.map((r) => Math.floor((total * r) / sum / 1000) * 1000);
  if (out.length) out[out.length - 1]! += total - out.reduce((a, x) => a + x, 0);
  return out;
}

/** 예정일 규칙 → 날짜(YYYY-MM-DD). 기준 날짜가 없으면 null */
export function dueByRule(
  rule: DueRuleKey,
  p: {
    contractDate?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    /** 공정표가 있으면 6번째 공정 시작일 (명세: 중도금 = 6번째 공정 시작) */
    midDate?: string | null;
  },
): string | null {
  const d = (v?: string | null) => (v ? v.slice(0, 10) : null);
  const add = (v: string, days: number) => new Date(Date.parse(`${v}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const s = d(p.startDate);
  const e = d(p.endDate);
  switch (rule) {
    case 'CONTRACT':
      return d(p.contractDate);
    case 'START':
      return s;
    case 'MID':
      if (p.midDate) return d(p.midDate);
      if (!s || !e) return null;
      return add(s, Math.round((Date.parse(e) - Date.parse(s)) / 86_400_000 / 2));
    case 'END_PLUS_3':
      return e ? add(e, 3) : null;
  }
}

/** 회차 상태: 완납 · 일부 입금 · 연체 · 예정 */
export const MILESTONE_STATE = {
  PAID: '완납',
  PARTIAL: '일부 입금',
  OVERDUE: '연체',
  DUE: '예정',
} as const;
export type MilestoneStateKey = keyof typeof MILESTONE_STATE;

export function milestoneState(m: { amount: number; paid: number; dueDate: string | null }, today: string): MilestoneStateKey {
  if (m.paid >= m.amount && m.amount > 0) return 'PAID';
  if (m.dueDate && m.dueDate.slice(0, 10) < today) return 'OVERDUE';
  if (m.paid > 0) return 'PARTIAL';
  return 'DUE';
}

/**
 * 공정표 자동 생성용 공종별 기본 일수(작업일). [제안] 실제 값은 대표 확인 뒤 설정(schedule.tradeDays)으로 옮긴다.
 * 순서는 TRADES 순서(철거 → 설비 → 전기 → 목공 → 도장 → 타일 → 욕실 → 도배 → 바닥 → 가구 → 창호 → 조명 → 마무리).
 */
export const TRADE_DAYS: Record<(typeof TRADES)[number], number> = {
  '가설·철거': 3,
  설비: 2,
  '전기·조명': 2,
  목공: 5,
  '도장·필름': 3,
  타일: 3,
  욕실: 3,
  도배: 2,
  바닥: 2,
  주방가구: 1,
  맞춤가구: 2,
  '창호·중문': 1,
  조명기구: 1,
  '기타·관리': 1,
};

/** 공정표에서 일하지 않는 요일 (0 = 일요일) */
export const SCHEDULE_OFF_DAYS = [0];

const addDays = (v: string, n: number) =>
  new Date(Date.parse(`${v}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const isOff = (v: string) => SCHEDULE_OFF_DAYS.includes(new Date(`${v}T00:00:00Z`).getUTCDay());

/** 쉬는 날이면 다음 작업일로 */
export function nextWorkDay(v: string) {
  let d = v;
  while (isOff(d)) d = addDays(d, 1);
  return d;
}

/** 작업일 n 일짜리 공정의 마지막 날 (시작일 포함) */
export function endAfterWorkDays(start: string, days: number) {
  let d = nextWorkDay(start);
  for (let left = Math.max(1, days) - 1; left > 0; left--) d = nextWorkDay(addDays(d, 1));
  return d;
}

/**
 * 공정표 자동 생성: 공종을 순서대로 이어 붙인다. trades 를 주면(계약 견적에 나온 공종) 그 공종만.
 * 돌려주는 값: [{ trade, name, startDate, endDate }] (YYYY-MM-DD)
 */
export function autoSchedule(start: string, trades?: string[]) {
  const list = TRADES.filter((t) => !trades?.length || trades.includes(t));
  const out: { trade: string; name: string; startDate: string; endDate: string }[] = [];
  let cur = nextWorkDay(start);
  for (const t of list) {
    const end = endAfterWorkDays(cur, TRADE_DAYS[t]);
    out.push({ trade: t, name: t === '기타·관리' ? '마무리 · 입주 청소' : t, startDate: cur, endDate: end });
    cur = nextWorkDay(addDays(end, 1));
  }
  return out;
}

/** 현장일지 날씨 */
export const WEATHER = ['맑음', '흐림', '비', '눈'] as const;

/** 발주 · 지출 상태. 발주 요청 → 발주 완료 → 입고 → 결제 완료 (명세 확인) */
export const EXPENSE_STATUS = {
  REQUESTED: '발주 요청',
  ORDERED: '발주 완료',
  RECEIVED: '입고',
  PAID: '결제 완료',
} as const;
export type ExpenseStatusKey = keyof typeof EXPENSE_STATUS;
export const EXPENSE_STATUS_KEYS = Object.keys(EXPENSE_STATUS) as ExpenseStatusKey[];

/** 지출 첨부 종류 */
export const EXPENSE_FILE_KINDS = ['영수증', '세금계산서', '거래명세서', '견적서', '입고 사진', '기타'] as const;

/** 입고 확인 줄 상태. 수량은 '정상으로 받은 수량', 모자란 만큼이 문제 */
export const RECEIPT_STATES = { OK: '정상', SHORT: '부족', DAMAGED: '파손', WRONG: '다른 물건' } as const;
export type ReceiptStateKey = keyof typeof RECEIPT_STATES;
export const RECEIPT_STATE_KEYS = Object.keys(RECEIPT_STATES) as ReceiptStateKey[];

/** 마감재 분류 (명세: 바닥 · 벽 · 주방 · 욕실 · 조명 · 도어) */
export const MATERIAL_CATEGORIES = ['바닥', '벽 · 도배', '타일', '주방', '욕실', '조명', '도어 · 창호', '가구', '기타'] as const;

/** 마감재 분류 → 발주할 때 공종 */
export const MATERIAL_TRADE: Record<string, string> = {
  바닥: '바닥',
  '벽 · 도배': '도배',
  타일: '타일',
  주방: '주방가구',
  욕실: '욕실',
  조명: '조명기구',
  '도어 · 창호': '창호·중문',
  가구: '맞춤가구',
  기타: '기타·관리',
};

/** 현장 마감재 선택 상태. 후보 → 고객 확정 → 발주 */
export const FINISH_STATUS = {
  CANDIDATE: '후보',
  CONFIRMED: '고객 확정',
  ORDERED: '발주',
} as const;
export type FinishStatusKey = keyof typeof FINISH_STATUS;
export const FINISH_STATUS_KEYS = Object.keys(FINISH_STATUS) as FinishStatusKey[];

/** 고객 페이지에 보일 묶음 */
export const SHARE_SECTION_LABEL = {
  sched: '공정',
  photos: '현장 사진',
  finish: '마감재',
  pay: '결제 일정',
  as: 'A/S 접수',
  dates: '주요 일정',
  news: '현장 소식',
  design: '시안',
  talk: '상담 요약',
  quote: '견적서',
  contact: '연락처',
  ask: '요청 처리 현황',
} as const;
export const SHARE_SECTIONS = Object.keys(SHARE_SECTION_LABEL) as string[];

/* ── 견적 단가표 · 템플릿 ── */
/** 단가표 수량 기준: 고정 수량 · 평형 비례 (평형 × 수량) */
export const PRICE_BASIS = { EA: '고정 수량', PYEONG: '평형 × 수량' } as const;
export type PriceBasis = keyof typeof PRICE_BASIS;
export const PRICE_BASIS_KEYS = Object.keys(PRICE_BASIS) as PriceBasis[];
export interface TemplateLine {
  priceItemId: string;
  space: string;
  trade: string;
  name: string;
  spec: string | null;
  unit: string;
  basis: string;
  qty: number;
  price: number;
  cost?: number;
}
/** 줄 수량: 평형 비례면 평형 × 수량 (소수 둘째 자리 반올림, 평형이 없으면 수량 그대로) */
export function templateQty(basis: string, qty: number, pyeong: number | null | undefined) {
  if (basis !== 'PYEONG' || !pyeong) return qty;
  return Math.round(pyeong * qty * 100) / 100;
}
/** 템플릿 → 견적 줄. 뺀 공종(excluded)은 건너뛴다 */
export function templateLines(lines: TemplateLine[], pyeong: number | null | undefined, excluded: string[] = []) {
  return lines
    .filter((l) => !excluded.includes(l.trade))
    .map((l) => ({
      space: l.space,
      trade: l.trade,
      name: l.name,
      spec: l.spec,
      unit: l.unit,
      qty: templateQty(l.basis, l.qty, pyeong),
      price: l.price,
      cost: l.cost,
      priceItemId: l.priceItemId,
    }));
}

/* ── 부가세 · 증빙 ── */
/** 매출 증빙 (입금마다). 없으면 '발행 필요' */
export const SALES_EVIDENCE = {
  TAX_INVOICE: '세금계산서',
  CASH_RECEIPT: '현금영수증',
  CARD: '카드 결제',
  NONE: '발행 안 함',
} as const;
export type SalesEvidence = keyof typeof SALES_EVIDENCE;
export const SALES_EVIDENCE_KEYS = Object.keys(SALES_EVIDENCE) as SalesEvidence[];
/** 매입 증빙 (지출마다). 없으면 '확인 필요' */
export const PURCHASE_EVIDENCE = {
  TAX_INVOICE: '세금계산서',
  CARD: '사업용 카드',
  CASH_RECEIPT: '현금영수증 (지출증빙)',
  SIMPLE: '간이영수증 (공제 안 됨)',
  NONE: '증빙 없음 (개인 · 면세 등)',
} as const;
export type PurchaseEvidence = keyof typeof PURCHASE_EVIDENCE;
export const PURCHASE_EVIDENCE_KEYS = Object.keys(PURCHASE_EVIDENCE) as PurchaseEvidence[];
/** 매입세액을 공제받는 증빙 */
export const DEDUCTIBLE: readonly string[] = ['TAX_INVOICE', 'CARD', 'CASH_RECEIPT'];
/** VAT 포함 금액 → 공급가 · 세액 (10%) */
export function vatSplit(amount: number) {
  const supply = Math.round(amount / 1.1);
  return { supply, vat: amount - supply };
}
/** 매출 증빙 기본값: 카드로 받았으면 카드 결제 */
export const salesEvidenceOf = (evidence: string | null | undefined, method: string | null | undefined) =>
  evidence ?? (method === '카드' ? 'CARD' : null);
/** 매입 증빙 기본값: 세금계산서 첨부가 있으면 세금계산서, 카드로 냈으면 사업용 카드 */
export const purchaseEvidenceOf = (evidence: string | null | undefined, method: string | null | undefined, fileKinds: string[]) =>
  evidence ?? (fileKinds.includes('세금계산서') ? 'TAX_INVOICE' : method === '카드' ? 'CARD' : null);
/** 분기 (1~4) 날짜 범위와 신고 이름. 1 · 3분기는 예정, 2 · 4분기는 확정 신고 */
export function vatQuarter(year: number, q: number) {
  const from = `${year}-${String((q - 1) * 3 + 1).padStart(2, '0')}-01`;
  const to = new Date(Date.UTC(year, q * 3, 0)).toISOString().slice(0, 10);
  const due = q === 4 ? `${year + 1}-01-25` : `${year}-${String(q * 3 + 1).padStart(2, '0')}-25`;
  const label = `${year}년 ${q <= 2 ? 1 : 2}기 ${q % 2 ? '예정' : '확정'} (${(q - 1) * 3 + 1}~${q * 3}월)`;
  return { from, to, due, label };
}

/** 협력업체 결제 조건: 지출일(발주 · 지출 날짜)에서 지급 예정일을 정한다 */
export const VENDOR_PAY_TERMS = {
  ON_ORDER: '바로 (발주 · 지출일)',
  DAYS_7: '7일 뒤',
  DAYS_15: '15일 뒤',
  DAYS_30: '30일 뒤',
  MONTH_END_10: '월말 마감 · 다음 달 10일',
  MONTH_END_25: '월말 마감 · 다음 달 25일',
} as const;
export type VendorPayTerm = keyof typeof VENDOR_PAY_TERMS;
export const VENDOR_PAY_TERM_KEYS = Object.keys(VENDOR_PAY_TERMS) as VendorPayTerm[];
/** 지급 예정일 (YYYY-MM-DD). 조건이 없으면 바로 */
export function payDueOf(base: string, term?: string | null): string {
  const d = new Date(`${base.slice(0, 10)}T00:00:00Z`);
  const plus = (n: number) => new Date(d.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  switch (term) {
    case 'DAYS_7':
      return plus(7);
    case 'DAYS_15':
      return plus(15);
    case 'DAYS_30':
      return plus(30);
    case 'MONTH_END_10':
    case 'MONTH_END_25':
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, term === 'MONTH_END_10' ? 10 : 25)).toISOString().slice(0, 10);
    default:
      return base.slice(0, 10);
  }
}

/** 현장 문서함에 올리는 문서 종류 */
export const PROJECT_DOC_KINDS = ['도면', '허가 · 신고', '계약 원본', '견적 원본', '시공 자료', '기타'] as const;
export type ProjectDocKind = (typeof PROJECT_DOC_KINDS)[number];

/** A/S 상태. 접수 → 방문 예정 → 처리 완료 (또는 취소) */
export const AS_STATUS = {
  RECEIVED: '접수',
  SCHEDULED: '방문 예정',
  DONE: '처리 완료',
  CANCELED: '취소',
} as const;
export type AsStatusKey = keyof typeof AS_STATUS;
export const AS_STATUS_KEYS = Object.keys(AS_STATUS) as AsStatusKey[];

/** A/S 접수 경로 */
export const AS_SOURCES = ['전화', '문자 · 카톡', '고객 페이지', '현장 방문', '기타'] as const;
/** A/S 사진 종류 */
export const AS_PHOTO_KINDS = ['접수', '처리 전', '처리 후'] as const;

/** 하자 보증: 준공일로부터 1년, 설비 · 방수(욕실)는 2년 (견적서 비고와 같다) */
export const WARRANTY_NOTE = '준공일로부터 1년 (설비 · 방수 2년)';
export const warrantyYears = (trade: string | null | undefined) => (trade === '설비' || trade === '욕실' ? 2 : 1);
/** 보증 끝나는 날 (YYYY-MM-DD). 준공일이 없으면 null */
export function warrantyEnd(completedOn: string | null | undefined, trade: string | null | undefined) {
  if (!completedOn) return null;
  const y = Number(completedOn.slice(0, 4)) + warrantyYears(trade);
  const md = completedOn.slice(4, 10);
  // 2월 29일 준공은 평년이면 2월 28일까지
  return md === '-02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? `${y}-02-28` : `${y}${md}`;
}

/** 하자 보증서 표: 보증 기간별로 공종을 묶는다 (긴 기간 먼저). 공종이 없으면 일반 · 설비 두 줄 */
export function warrantyRows(trades: string[], completedOn: string) {
  const uniq = [...new Set(trades.filter(Boolean))];
  const list = uniq.length ? uniq : ['일반 공종', '설비'];
  const by = new Map<number, string[]>();
  for (const t of list) {
    const y = warrantyYears(t);
    by.set(y, [...(by.get(y) ?? []), t]);
  }
  return [...by.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([years, ts]) => ({ years, trades: ts, until: warrantyEnd(completedOn, ts[0])! }));
}

/** 준공 확인 상태 */
export const COMPLETION_STATUS = {
  REQUESTED: '확인 대기',
  SIGNED: '손님 서명',
  RECORDED: '확인 기록',
  CANCELED: '거둠',
  SUPERSEDED: '다시 받음',
} as const;
export type CompletionStatusKey = keyof typeof COMPLETION_STATUS;

/** 급여: 월급(직원) · 일당(현장 인력) */
export const PAY_KIND = { MONTHLY: '월급', DAILY: '일당' } as const;
export type PayKindKey = keyof typeof PAY_KIND;
export const PAY_KIND_KEYS = Object.keys(PAY_KIND) as PayKindKey[];
export const PAY_STUB_STATUS = { DRAFT: '정산 중', PAID: '지급 완료' } as const;
export type PayStubStatusKey = keyof typeof PAY_STUB_STATUS;

/**
 * 일용근로소득 원천징수(하루 기준): (일당 − 15만원) × 6% × (1 − 55% 세액공제) = 소득세, 지방소득세는 그 10%.
 * 10원 미만 버림, 소득세 1,000원 미만은 걷지 않는다(소액부징수). 고용보험 등 4대보험은 따로(직접 넣는다).
 * 돌려주는 값: 그날 공제할 소득세 + 지방소득세 (제안값, 세무사 확인용)
 */
export function dailyWageTax(daily: number) {
  const cut10 = (n: number) => Math.floor(n / 10) * 10;
  const income = cut10(Math.max(0, daily - 150_000) * 0.06 * 0.45);
  if (income < 1000) return 0;
  return income + cut10(income * 0.1);
}

/** 3.3% 사업소득 원천징수(프리랜서 · 외주 인력으로 신고하는 경우): 소득세 3% + 지방세 0.3%, 10원 미만 버림 */
export const freelancerTax = (amount: number) => Math.floor((amount * 0.03) / 10) * 10 + Math.floor((amount * 0.003) / 10) * 10;

/**
 * 연결(메뉴 conn)에 보이는 외부 계정. 비밀번호 · 토큰은 콘솔에서 받지 않는다:
 * 로그인해서 쓰는 곳(at 'macmini')은 맥미니 수집기에만, 공식 API 키(at 'server')는 서버 환경변수에만 둔다.
 * 상태는 맥미니 수집기 · 서버가 확인해 ExternalAccount 에 남긴다.
 * 2026-12-28 네이버 플레이스 · 톡톡 · 카카오 채널은 쓰지 않아 뺐다(인스타 · 스레드 · 오늘의집만).
 */
export const EXTERNAL_ACCOUNTS = [
  { kind: 'ohou', label: '오늘의집', use: '시공 사례 · 상담 신청 · 리뷰', at: 'macmini' },
  { kind: 'naver_place', label: '네이버 플레이스', use: '방문자 리뷰 가져오기 · 답글 (개발사 네이버 계정 하나로, 맥미니 로그인)', at: 'macmini' },
  { kind: 'litly', label: '리틀리', use: '문의 (리틀리가 적어 두는 구글 시트를 서버가 읽어 옴)', at: 'server' },
  { kind: 'meta', label: '인스타그램 · 스레드', use: '현장 사진 게시물 올리기 (Meta 공식 API, 로그인으로 연결)', at: 'server' },
] as const;
export type ExternalAccountKind = (typeof EXTERNAL_ACCOUNTS)[number]['kind'];
export const EXTERNAL_KINDS = EXTERNAL_ACCOUNTS.map((a) => a.kind) as ExternalAccountKind[];
/** 계정 상태 (ExternalAccount.status) */
export const ACCOUNT_STATUS = {
  not_set: '연결 전',
  checking: '확인 중',
  connected: '연결됨',
  login_failed: '로그인 실패',
  /** 리틀리 구글 시트를 서비스 계정에 공유하지 않았을 때 */
  no_access: '권한 필요',
  expired: '만료',
  revoked: '해지됨',
} as const;
export type AccountStatusKey = keyof typeof ACCOUNT_STATUS;

/**
 * 루틴 (메뉴 routines). at 'server' 는 서버가 매일 time(KST)에 돌리고, at 'macmini' 는 맥미니 수집기가 생기면(6단계) 돈다.
 * 알림은 앱 안 알림함으로 간다.
 */
/** 손볼 곳 (펀치리스트) */
export const PUNCH_STATUS = { OPEN: '남음', DONE: '처리함' } as const;
export type PunchStatusKey = keyof typeof PUNCH_STATUS;
export const PUNCH_SOURCE = { staff: '점검', customer: '손님' } as const;
/** 위치 고르기 (직접 적어도 된다) */
export const PUNCH_LOCATIONS = ['현관', '거실', '주방', '안방', '작은방', '드레스룸', '욕실', '베란다', '복도', '전체'] as const;
/** 손님이 고객 페이지에서 남길 수 있는 남은 손볼 곳 수 */
export const PUNCH_CUSTOMER_MAX = 30;

/** 품질 점검: 공정이 끝날 때 공종마다 확인할 기본 항목 (공종이 없으면 점검 안 해도 된다) */
export const INSPECTION_ITEMS: Partial<Record<(typeof TRADES)[number], readonly string[]>> = {
  '가설·철거': ['보양 설치 (엘리베이터 · 복도 · 현관)', '철거 범위가 도면과 같음', '폐기물 반출 · 청소', '끊은 배관 · 전선 마감 처리'],
  설비: ['급수 배관 수압 시험 (30분 압력 유지)', '배수 구배 · 누수 없음', '난방 배관 누수 없음', '매립 전 배관 위치 사진'],
  '전기·조명': ['누전 차단기 작동', '분전반 회로 표기', '콘센트 · 스위치 위치가 도면과 같음', '매립 전 배관 사진', '접지 확인'],
  목공: ['수평 · 수직', '몰딩 · 걸레받이 이음 마감', '문틀 직각 · 문 여닫힘', '천장 단차 · 처짐 없음'],
  '도장·필름': ['들뜸 · 기포 없음', '이음 · 모서리 마감', '지정 색상과 같음', '주변 오염 없음'],
  타일: ['줄눈 고름 · 깨짐 없음', '두드려 봐서 들뜸 없음', '물 빠짐(구배) 확인', '코너 · 마감재 처리'],
  욕실: ['방수 담수 시험 48시간', '배수구 물 빠짐', '수전 · 도기 고정 · 누수 없음', '실리콘 마감', '환풍기 작동'],
  도배: ['이음매 벌어짐 없음', '들뜸 · 기포 없음', '몰딩 · 콘센트 주변 마감', '오염 · 찢김 없음'],
  바닥: ['수평 · 들뜸 없음', '걸레받이 틈 마감', '문 아래 걸림 없음', '긁힘 · 오염 없음'],
  주방가구: ['수평 · 문짝 간격', '상판 이음 · 실리콘', '싱크 배수 · 수전 누수 없음', '후드 · 가전 작동'],
  맞춤가구: ['수평 · 문짝 간격', '경첩 · 레일 작동', '벽 고정', '마감 오염 없음'],
  '창호·중문': ['여닫힘 · 잠금 작동', '실리콘 · 코킹 마감', '유리 깨짐 · 오염 없음', '레일 · 아래 걸림 없음'],
  조명기구: ['모든 등 켜짐', '고정 상태', '디밍 · 스위치 작동', '커버 오염 없음'],
};
export const INSPECTION_RESULTS = { ok: '이상 없음', fix: '고칠 것', na: '해당 없음' } as const;
export type InspectionResult = keyof typeof INSPECTION_RESULTS;
export const INSPECTION_RESULT_KEYS = Object.keys(INSPECTION_RESULTS) as InspectionResult[];
export const INSPECTION_STATUS = { DRAFT: '점검 중', DONE: '점검 끝' } as const;
/** 점검표 한 장 항목 · 사진 최대 */
export const INSPECTION_MAX_ITEMS = 30;
export const INSPECTION_MAX_PHOTOS = 30;

/** 협력업체 평가 항목 (1~5) */
export const VENDOR_REVIEW_ITEMS = { schedule: '일정 지킴', quality: '마감 품질', manner: '소통 · 뒷정리' } as const;
export type VendorReviewItem = keyof typeof VENDOR_REVIEW_ITEMS;
export const VENDOR_REVIEW_ITEM_KEYS = Object.keys(VENDOR_REVIEW_ITEMS) as VendorReviewItem[];
/** 이 점수 미만이면 '주의' 업체 */
export const VENDOR_SCORE_WARN = 3;
/** 공정이 끝난 뒤 이 날수 안의 것만 '평가 기다림'에 올린다 */
export const VENDOR_REVIEW_WINDOW_DAYS = 60;

/** 영업 현황: 이 날수만큼 아무 기록(상담 · 상태 · 견적)이 없으면 '연락 끊김' */
export const SALES_STALE_DAYS = { NEW: 1, APPOINTMENT: 7, SURVEY: 7, QUOTED: 5 } as const;
/** 영업 현황 평수대 */
export const SALES_PYEONG_BANDS = [
  { key: '~24', label: '24평 이하', max: 24 },
  { key: '25-34', label: '25~34평', max: 34 },
  { key: '35-44', label: '35~44평', max: 44 },
  { key: '45~', label: '45평 이상', max: Infinity },
] as const;

export const ROUTINES = [
  { key: 'brief.morning', label: '아침 요약', desc: '오늘 공정 · 상담 일정 · 받을 돈 · 새 문의 · A/S 를 대표에게 한 번에', at: 'server', time: '07:30' },
  { key: 'payment.due', label: '결제 예정 · 연체 알림', desc: '3일 안에 받을 회차와 연체 회차를 수금 담당 · 현장 담당에게', at: 'server', time: '09:00' },
  { key: 'lead.stale', label: '연락 안 한 문의 알림', desc: '하루 넘게 연락 기록 없는 신규 문의와, 상담 · 실측 뒤 7일 · 견적 뒤 5일 넘게 기록이 없는 문의를 담당자에게', at: 'server', time: '10:00' },
  { key: 'as.unscheduled', label: 'A/S 일정 미정 알림', desc: '접수 뒤 이틀 넘게 방문 일정이 없는 A/S 를 담당에게', at: 'server', time: '10:00' },
  { key: 'vendor.pay', label: '협력업체 지급 알림', desc: '오늘 지급할 협력업체 대금과 밀린 지급을 원가 권한이 있는 지출 담당에게', at: 'server', time: '09:10' },
  { key: 'vat.check', label: '부가세 증빙 점검', desc: '신고 달(1 · 4 · 7 · 10월) 10일 · 20일에 지난 분기 매출 증빙 빠짐 · 매입 확인 필요 건수를 수금 · 손익 담당에게', at: 'server', time: '09:20' },
  { key: 'care.due', label: '사후 관리 연락 알림', desc: '준공 한 달 안부 · 1년 점검 제안 · 2년 보증 만료 안내 때가 된 현장을 현장 담당 · A/S 담당에게', at: 'server', time: '09:30' },
  { key: 'week.report', label: '주간 공사 보고 초안', desc: '월요일 아침, 공사 중인 현장마다 지난주 공정률 · 마친 공정 · 이번 주 일정 · 사진 보고 초안을 만들어 현장 담당에게 (확인하고 고객 페이지에 올림)', at: 'server', time: '08:30' },
  { key: 'month.report', label: '월마감 리포트', desc: '매달 1일, 지난달 입금 · 원가 · 현금 흐름 · 부가세 예상 · 남은 돈을 원가 권한이 있는 수금 · 손익 담당에게 (확인하고 마감)', at: 'server', time: '08:40' },
  { key: 'schedule.tomorrow', label: '내일 시작 공정 알림', desc: '내일 시작하는 공정을 현장 담당에게 (업체 연락 확인용)', at: 'server', time: '17:00' },
  { key: 'sns.token', label: '인스타 · 스레드 로그인 연장', desc: '연결 화면에서 로그인한 인스타 · 스레드 60일 토큰을 만료 전에 연장한다 (실패하면 연결 화면에 다시 연결 표시)', at: 'server', time: '04:30' },
  { key: 'ohou.inquiries', label: '오늘의집 상담 신청 모으기', desc: '맥미니 수집기가 오늘의집 시공 파트너센터의 새 상담 신청을 읽어 문의 · 상담에 넣는다 (연결 화면에서 오늘의집이 연결됨일 때)', at: 'macmini', time: '3분마다 (08~22시)' },
] as const;
export type RoutineKey = (typeof ROUTINES)[number]['key'];
export const ROUTINE_RUN_STATUS = { running: '도는 중', ok: '완료', skipped: '보낼 것 없음', failed: '실패' } as const;

/** 인스타 · 스레드 계정 */
export const SNS_ACCOUNTS = { ig: '인스타그램', th: '스레드' } as const;
export type SnsAccount = keyof typeof SNS_ACCOUNTS;
/** 올리는 방식 (더비서 라이트 POST_CHANNEL 과 같다): 인스타 피드 · 릴스 · 스토리, 스레드 */
export const SNS_CHANNELS = { ig: '인스타 피드', reel: '릴스', story: '스토리', th: '스레드' } as const;
export type SnsChannel = keyof typeof SNS_CHANNELS;
export const SNS_CHANNEL_KEYS = Object.keys(SNS_CHANNELS) as SnsChannel[];
/** 방식마다 쓰는 계정 */
export const SNS_CHANNEL_ACCOUNT: Record<SnsChannel, SnsAccount> = { ig: 'ig', reel: 'ig', story: 'ig', th: 'th' };
/** 글자 수 한도 (인스타 캡션 2,200 · 스레드 500 · 스토리는 글 없음) */
export const SNS_MAX_TEXT: Record<SnsChannel, number> = { ig: 2200, reel: 2200, story: 0, th: 500 };
/** 게시물 상태 */
export const SNS_STATUS = {
  draft: '임시 저장',
  scheduled: '예약됨',
  publishing: '올리는 중',
  done: '게시됨',
  partial: '일부 실패',
  failed: '실패',
  canceled: '취소',
} as const;
export type SnsStatusKey = keyof typeof SNS_STATUS;
/** 채널마다 올린 결과 */
export const SNS_TARGET_STATUS = { pending: '올리는 중', done: '게시됨', failed: '실패', skipped: '건너뜀' } as const;
export type SnsTargetStatus = keyof typeof SNS_TARGET_STATUS;
/** 댓글 답글 상태 */
export const SNS_REPLY_STATUS = { none: '답 안 함', posting: '올리는 중', posted: '답글 등록', failed: '등록 실패', skipped: '넘김' } as const;
/** 답글을 다는 채널: 인스타 · 스레드 댓글 + 네이버 플레이스 방문자 리뷰 (nv 는 맥미니 수집기가 올린다) */
export const COMMENT_CHANNELS = { ig: '인스타그램', th: '스레드', nv: '네이버 플레이스' } as const;
export type CommentChannel = keyof typeof COMMENT_CHANNELS;
export type SnsReplyStatus = keyof typeof SNS_REPLY_STATUS;

/** 채널별 본문: 캡션 + 해시태그 (스토리는 글 없음, 스레드는 500자). 라이트 captionFor 와 같다 */
export function snsCaptionFor(ch: SnsChannel, caption: string, hashtags: string[]) {
  if (ch === 'story') return '';
  const tags = hashtags.map((h) => `#${h.replace(/^#+/, '')}`).join(' ');
  const full = tags ? `${caption.trim()}\n\n${tags}` : caption.trim();
  return full.slice(0, SNS_MAX_TEXT[ch]);
}

/**
 * 시공 사진 게시물 글 초안. 고객 이름이 들어가지 않게 단지명 · 지역 · 평수 · 공종만 쓴다.
 * place 는 '삼봉 OO아파트' 처럼 손님이 알아볼 수 없을 정도로만.
 */
export function snsCaptionDraft(d: { place?: string | null; pyeong?: number | null; trades: string[]; brand?: string }) {
  const brand = d.brand ?? '엘케이빌더';
  const head = [d.place?.trim(), d.pyeong ? `${d.pyeong}평` : null].filter(Boolean).join(' ');
  const trades = [...new Set(d.trades.filter(Boolean))];
  const lines = [
    `${head ? `${head} ` : ''}인테리어 시공 기록`,
    '',
    trades.length ? `${trades.join(' · ')} 공사를 마쳤어요.` : '공사를 마쳤어요.',
    '생활하시면서 편한 동선과 오래가는 마감을 먼저 생각했어요.',
    '',
    '상담 · 실측 문의는 프로필 링크로 남겨 주세요.',
    '',
    [
      `#${brand}`,
      '#완주인테리어',
      '#전주인테리어',
      '#아파트인테리어',
      '#리모델링',
      d.pyeong ? `#${d.pyeong}평인테리어` : null,
      ...trades.slice(0, 4).map((t) => `#${t.replace(/[·\s]/g, '')}`),
    ]
      .filter(Boolean)
      .join(' '),
  ];
  return lines.join('\n');
}

/**
 * 문자 (솔라피 SMS · LMS). 보내기를 누르면 바로 나간다(승인함은 2026-12-30 뺐다).
 * menu: 이 종류를 만들 수 있는 메뉴(WRITE). 알림톡은 카카오 템플릿 승인 뒤에 붙인다.
 */
export const MSG_KINDS = {
  'estimate.link': { label: '견적서 링크', menu: 'studio' },
  'pay.notice': { label: '입금 안내', menu: 'proj' },
  'share.link': { label: '고객 페이지 링크', menu: 'proj' },
  'share.progress': { label: '공사 진행 안내', menu: 'proj' },
  'vendor.schedule': { label: '2주 공정 안내', menu: 'sched' },
  'as.received': { label: 'A/S 접수 안내', menu: 'as' },
  'as.visit': { label: 'A/S 방문 안내', menu: 'as' },
  'as.done': { label: 'A/S 처리 완료 안내', menu: 'as' },
  'lead.received': { label: '견적 문의 접수 안내', menu: 'lead' },
  'lead.decline': { label: '견적 문의 거절 안내', menu: 'lead' },
  'office.meeting': { label: '고객 미팅 안내', menu: 'office' },
  'care.notice': { label: '사후 관리 안내', menu: 'as' },
  'week.report': { label: '주간 공사 보고', menu: 'proj' },
  'survey.link': { label: '만족도 조사', menu: 'as' },
  'punch.vendor': { label: '손볼 곳 업체 안내', menu: 'proj' },
  'cust.task': { label: '공정 시작 안내', menu: 'proj' },
  'cust.inspect': { label: '품질 점검 안내', menu: 'proj' },
  'cust.punch': { label: '손볼 곳 처리 안내', menu: 'proj' },
  'cust.completion': { label: '준공 확인 요청', menu: 'proj' },
} as const;

/** 손님 안내 종류 (현장 화면의 '손님 안내' 버튼으로 보낸다) */
export const CUSTOMER_NOTICES = {
  'cust.task': { label: '공정 시작 전날', desc: '내일 시작하는 공정 (오후 4시에 한 번)' },
  'cust.inspect': { label: '품질 점검 끝', desc: '고객 페이지에 보이기로 한 점검표를 끝냈을 때' },
  'cust.punch': { label: '손볼 곳 처리', desc: '손님이 고객 페이지에 남긴 손볼 곳을 처리했을 때' },
  'cust.completion': { label: '준공 확인 요청', desc: '준공 확인을 요청했을 때 (고객 페이지에서 서명)' },
} as const;
export type CustomerNoticeKind = keyof typeof CUSTOMER_NOTICES;
export const CUSTOMER_NOTICE_KEYS = Object.keys(CUSTOMER_NOTICES) as CustomerNoticeKind[];
export type MsgKind = keyof typeof MSG_KINDS;
export const MSG_KIND_KEYS = Object.keys(MSG_KINDS) as MsgKind[];
/** 화면 상태: 승인 대기 · 승인됨(보내는 중) · 보냄 · 실패 · 반려(거둠 포함) */
export const MSG_STATUS = {
  PENDING: '승인 대기',
  APPROVED: '보내는 중',
  SENT: '보냄',
  FAILED: '실패',
  REJECTED: '반려',
} as const;
export type MsgStatusKey = keyof typeof MSG_STATUS;
/** LMS 한도(바이트, 한글 2바이트). 90바이트를 넘으면 LMS 로 간다 */
/** 한 달에 보낼 수 있는 건수. 요금제가 정해지기 전이라 예시 값이다 */
export const MSG_MONTH_LIMIT = 300;
export const MSG_SMS_BYTES = 90;
export const MSG_MAX_BYTES = 2000;
/** 문자 바이트 수 (솔라피 기준: 한글 등 2바이트, 영문 · 숫자 1바이트) */
export const msgBytes = (s: string) => [...s].reduce((a, c) => a + (c.charCodeAt(0) > 127 ? 2 : 1), 0);

/* ── 변경 · 추가 공사 ── */
export const CHANGE_STATUS = {
  DRAFT: '작성 중',
  REQUESTED: '동의 대기',
  APPROVED: '합의 · 반영',
  CANCELED: '취소',
} as const;
export type ChangeStatusKey = keyof typeof CHANGE_STATUS;
export const CHANGE_PAY_MODE = { SEPARATE: '따로 회차로 받기', LAST: '마지막 회차에 더하기' } as const;
export type ChangePayMode = keyof typeof CHANGE_PAY_MODE;
/** 변경 공사 한 줄. 단가 · 원가는 VAT 별도, 감액은 단가를 음수로 */
export interface ChangeLine {
  name: string;
  spec?: string;
  qty: number;
  unit: string;
  price: number;
  cost?: number;
}
/** 변경 공사 합계: 공급가 = Σ(수량×단가), VAT 10%(감액이면 음수), 합계 VAT 포함 */
export function changeTotals(items: ChangeLine[]) {
  const supply = items.reduce((a, l) => a + Math.round(l.qty * l.price), 0);
  const vat = Math.round(supply * ESTIMATE_VAT_RATE);
  const cost = items.reduce((a, l) => a + Math.round(l.qty * (l.cost ?? 0)), 0);
  return { supply, vat, total: supply + vat, cost };
}

/* ── 사후 관리 (준공 뒤 연락) ── */
/** 준공 뒤 연락할 때. 날짜는 준공일 · 보증 끝나는 날로 정한다 */
export const CARE_KINDS = {
  'call.1m': { label: '한 달 안부 연락', desc: '준공 30일 뒤. 불편한 곳 확인 · 리뷰 부탁' },
  'visit.1y': { label: '1년 점검 방문 제안', desc: '1년 보증 끝나기 30일 전. 무료 점검 방문으로 하자를 미리 잡는다' },
  'end.2y': { label: '설비 · 욕실 보증 만료 안내', desc: '2년 보증 끝나기 30일 전' },
} as const;
export type CareKind = keyof typeof CARE_KINDS;
export const CARE_KIND_KEYS = Object.keys(CARE_KINDS) as CareKind[];
export const CARE_STATUS = { OPEN: '할 일', DONE: '완료', SKIPPED: '건너뜀' } as const;
export type CareStatusKey = keyof typeof CARE_STATUS;

const addDaysIso = (v: string, n: number) => new Date(Date.parse(`${v}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 준공일 · 보증 표로 연락 날짜를 정한다. 그 기간 보증이 없으면 그 연락은 없다 */
export function careDues(completedOn: string, warranty: { years: number; until: string }[]) {
  const out: { kind: CareKind; dueOn: string; until: string | null }[] = [{ kind: 'call.1m', dueOn: addDaysIso(completedOn, 30), until: null }];
  const y1 = warranty.find((w) => w.years === 1);
  const y2 = warranty.find((w) => w.years === 2);
  if (y1) out.push({ kind: 'visit.1y', dueOn: addDaysIso(y1.until, -30), until: y1.until });
  if (y2) out.push({ kind: 'end.2y', dueOn: addDaysIso(y2.until, -30), until: y2.until });
  return out;
}

/* ── 주간 공사 보고 ── */
export const WEEK_REPORT_STATUS = { DRAFT: '초안', PUBLISHED: '고객 페이지에 올림' } as const;
export type WeekReportStatusKey = keyof typeof WEEK_REPORT_STATUS;

export interface WeekReportData {
  /** 보고 주 (월요일 · 일요일, YYYY-MM-DD) */
  from: string;
  to: string;
  /** 주말 기준 공정률 · 지난주 말 공정률 (공정 기간 가중, 0~100) */
  progress: number | null;
  prevProgress: number | null;
  done: { trade: string; name: string }[];
  doing: { trade: string; name: string }[];
  next: { trade: string; name: string; start: string; end: string }[];
  /** 다음 주에 공정이 없을 때 그 뒤 첫 공정 */
  later?: { trade: string; name: string; start: string } | null;
  logs: number;
  photos: number;
}

/**
 * 공정률: 공정마다 기간(일)을 무게로, 끝난 공정은 1, 아닌 공정은 그날까지 지난 비율(최대 0.95).
 * 공정이 없으면 null
 */
export function scheduleProgress(tasks: { startDate: string; endDate: string; done: boolean }[], at: string) {
  const d = (v: string) => Date.parse(`${v.slice(0, 10)}T00:00:00Z`) / 86_400_000;
  let w = 0;
  let got = 0;
  const now = d(at);
  for (const t of tasks) {
    const s = d(t.startDate);
    const e = d(t.endDate);
    const len = Math.max(1, e - s + 1);
    w += len;
    got += t.done ? len : Math.min(0.95, Math.max(0, (now - s + 1) / len)) * len;
  }
  return w ? Math.round((got / w) * 100) : null;
}

const mdOf = (v: string) => `${Number(v.slice(5, 7))}/${Number(v.slice(8, 10))}`;

/** 주간 보고 문자 초안 (링크는 보낼 때 붙인다) */
export function weekReportText(d: WeekReportData, x: { company: string; customer: string | null; project: string }) {
  const names = (l: { trade: string; name: string }[]) =>
    [...new Set(l.map((t) => (t.name.includes(t.trade) || !t.trade ? t.name : `${t.trade} ${t.name}`)))].slice(0, 5).join(' · ');
  const diff = d.progress != null && d.prevProgress != null ? d.progress - d.prevProgress : null;
  const lines = [
    `[${x.company}] ${x.customer ?? '고객'}님, 안녕하세요.`,
    `${x.project} ${mdOf(d.from)}~${mdOf(d.to)} 공사 소식 전해 드려요.`,
    '',
    d.progress != null ? `공정률 ${d.progress}%${diff && diff > 0 ? ` (지난주보다 +${diff}%)` : ''}` : null,
    d.done.length ? `마친 공정: ${names(d.done)}` : null,
    d.doing.length ? `진행 중: ${names(d.doing)}` : null,
    d.next.length
      ? `이번 주 예정: ${d.next
          .slice(0, 5)
          .map((t) => `${t.trade === t.name ? t.name : `${t.trade} ${t.name}`}(${mdOf(t.start)}~)`)
          .join(' · ')}`
      : d.later
        ? `다음 공정: ${d.later.trade === d.later.name ? d.later.name : `${d.later.trade} ${d.later.name}`} ${mdOf(d.later.start)}부터 시작해요.`
        : '남은 공정 없이 마무리 점검만 남았어요.',
    d.photos ? `현장 사진 ${d.photos}장을 고객 페이지에 올려 두었어요.` : null,
    '',
    '궁금한 점은 이 번호로 편하게 연락 주세요.',
  ];
  return lines.filter((l) => l !== null).join('\n');
}

/* ── 만족도 조사 ── */
export const SURVEY_STATUS = { OPEN: '응답 기다림', DONE: '응답함' } as const;
export type SurveyStatusKey = keyof typeof SURVEY_STATUS;
/** 이 점수 이하면 대표 · 담당에게 바로 알리고 후속 연락 할 일로 남긴다 */
export const SURVEY_LOW = 3;
/** 이 점수 이상이면 리뷰 쓰기를 안내한다 */
export const SURVEY_REVIEW_MIN = 4;
export const SURVEY_SCORE_LABEL: Record<number, string> = { 1: '많이 아쉬워요', 2: '아쉬워요', 3: '보통이에요', 4: '좋아요', 5: '아주 좋아요' };
