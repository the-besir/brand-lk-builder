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
