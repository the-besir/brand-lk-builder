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

/** 현장 상태. 계약 → 착공 → 시공중 → 준공 → A/S */
export const PROJECT_STATUS = {
  CONTRACTED: '계약',
  STARTED: '착공',
  IN_PROGRESS: '시공중',
  COMPLETED: '준공',
  AFTER_SERVICE: 'A/S',
} as const;
export type ProjectStatusKey = keyof typeof PROJECT_STATUS;
export const PROJECT_STATUS_KEYS = Object.keys(PROJECT_STATUS) as ProjectStatusKey[];

/** 문의 유입 채널 (기존 ERP CH_SRC) */
export const LEAD_SOURCES = [
  '홈페이지',
  '리틀리',
  '인스타그램',
  '스레드',
  '네이버 플레이스',
  '네이버 톡톡',
  '카카오 채널',
  '오늘의집',
  '전화',
  '소개',
  '기타',
] as const;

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
export function estimateTotals(items: EstimateLine[], discountPct = 0) {
  const sale = items.reduce((s, l) => s + lineAmount(l), 0);
  const discount = Math.round((sale * discountPct) / 100);
  const supply = sale - discount;
  const vat = Math.round(supply * ESTIMATE_VAT_RATE);
  const total = supply + vat;
  const hasCost = items.every((l) => l.cost !== undefined);
  const cost = hasCost ? items.reduce((s, l) => s + Math.round(l.qty * (l.cost ?? 0)), 0) : null;
  const profit = cost === null ? null : supply - cost;
  const margin = profit === null || supply === 0 ? null : profit / supply;
  return { sale, discount, supply, vat, total, cost, profit, margin };
}
export type EstimateTotals = ReturnType<typeof estimateTotals>;
