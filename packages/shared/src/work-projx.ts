/** 프로젝트 목록 · 상세 틀(projx)이 쓰는 상수. 화면 상태 6개는 interior.ts 의 PROJECT_STATES */

/** 목록에서 상태 묶음을 보이는 순서 */
export const PROJX_STATE_ORDER = ['IN_PROGRESS', 'PLANNED', 'QUOTING', 'HALTED', 'ON_HOLD', 'COMPLETED'] as const;

/** 상태 이름 옆에 붙는 풀이 (만들기 화면) */
export const PROJX_STATE_HINT: Record<string, string> = {
  QUOTING: '견적 · 답사',
  PLANNED: '수주 · 착공 대기',
  IN_PROGRESS: '',
  HALTED: '진행 중 멈춤',
  ON_HOLD: '',
  COMPLETED: '',
};

/** 현장 캘린더 색 24가지의 이름 (PROJECT_COLORS 와 같은 순서) */
export const PROJECT_COLOR_NAMES = [
  '빨강', '주황', '노랑', '연두', '초록', '청록', '하늘', '파랑', '남색', '보라', '자주', '갈색',
  '진빨강', '진주황', '진노랑', '진연두', '진초록', '진청록', '진하늘', '진파랑', '진남색', '진보라', '진자주', '진갈색',
] as const;

/** 견적 요청 경로 추천 */
export const PROJX_SOURCES = ['네이버 검색', '네이버 블로그', '네이버 카페', '인스타그램', '유튜브', '당근마켓', '구글 검색', '지인 소개', '기존 고객 소개', '광고', '홈페이지 직접 접수', '기타'] as const;

/** 상세 탭 13개. sub 는 탭 안 작은 탭(맨 앞이 먼저 열린다). fixed 는 끌 수 없는 탭 */
export const PROJX_TABS = [
  // 앞의 8개가 밖에 보이고 나머지는 더보기에 들어간다
  { key: 'chat', label: '채팅' },
  { key: 'sched', label: '일정', fixed: true },
  { key: 'consult', label: '상담', sub: [['log', '상담 기록'], ['quote', '견적상담'], ['design', '3D 시안']] },
  { key: 'deal', label: '견적·계약', sub: [['estimate', '견적서 작성'], ['contract', '계약 금액']] },
  { key: 'order', label: '발주' },
  { key: 'site', label: '현장', sub: [['log', '현장일지'], ['memo', '메모'], ['photo', '사진'], ['inspect', '검사'], ['punch', '손볼 곳'], ['week', '주간 보고']] },
  { key: 'spend', label: '지출' },
  { key: 'settle', label: '정산', exec: true },
  { key: 'page', label: '고객 페이지' },
  { key: 'finish', label: '마감재' },
  { key: 'drive', label: '드라이브' },
  { key: 'tools', label: '편의기능' },
  { key: 'as', label: 'A/S' },
] as const satisfies readonly { key: string; label: string; fixed?: boolean; exec?: boolean; sub?: readonly (readonly [string, string])[] }[];
export type ProjxTabKey = (typeof PROJX_TABS)[number]['key'];
/** 옛 탭 주소(?tab=) → 새 탭 · 작은 탭 */
export const PROJX_TAB_ALIAS: Record<string, [ProjxTabKey, string?]> = {
  info: ['sched'], pay: ['deal', 'contract'], exp: ['spend'], log: ['site', 'log'], week: ['site', 'week'],
  check: ['site', 'inspect'], punch: ['site', 'punch'], docs: ['drive'],
};

/** 회사 공통 탭 설정 (Setting 'projx.tabs') */
export interface ProjxTabConfig {
  order: string[];
  off: string[];
  sub: Record<string, string[]>;
}

/** 메모 태그마다 쓰임새와 예시 */
export const MEMO_TAG_HINT: Record<string, { use: string; eg: string[] }> = {
  공사내용: { use: '시공 방법 · 치수 · 바뀐 내용', eg: ['안방 붙박이장 깊이 600 → 550', '주방 상부장 간접등 추가'] },
  현장환경: { use: '주차 · 엘리베이터 · 이웃 · 관리실', eg: ['엘리베이터 보양 9시 이후만', '지하 2층 B구역 주차'] },
  자재발주: { use: '주문할 자재 · 수량 · 도착일', eg: ['거실 타일 600각 42박스', '도어 손잡이 6개 추가'] },
  피드백: { use: '고객 · 팀이 남긴 의견', eg: ['거실 조명 색이 조금 노랗다고 하심', '필름 이음매 다시 보기'] },
  진행상황: { use: '지금 상황 한 줄. 정보 카드와 목록 카드에 바로 보여요', eg: ['입주 6/15 예정', '타일 끝 · 도배 대기'] },
  기타: { use: '회의 · 아이디어 · 할 일 · 거래처 · 그 밖의 모든 것', eg: ['금요일 2시 현장 미팅', '관리실 공사 신고 서류 챙기기'] },
};

/** 상담 기록 종류 5가지 → LeadLog 종류 */
export const CONSULT_KINDS = { 통화: 'CALL', 방문: 'VISIT', 상담: 'NOTE', 문자: 'MESSAGE', 회의: 'NOTE' } as const;
export type ConsultKind = keyof typeof CONSULT_KINDS;
export const CONSULT_KIND_KEYS = Object.keys(CONSULT_KINDS) as ConsultKind[];

/** A/S 귀책, 비용 부담. 상태 이름은 A/S 메뉴와 같은 AS_STATUS 를 쓴다 */
export const AS_FAULTS = ['시공 하자', '자재 불량', '고객 과실', '자연 마모', '기타'] as const;
export const AS_BEARERS = ['자사', '협력업체', '고객', '제조사'] as const;

/** 드라이브 기본 칸 */
export const DRIVE_FOLDERS = ['시안', '도면', '계약·스펙', '받은견적', '공사 전 사진', '공사 후 사진'] as const;
export const TRASH_DAYS = 30;

/** 현장정보 복사 · 일정 복사 문구 설정 (Setting 'projx.copy') */
export interface ProjxCopyConfig {
  site: { hello: string; bye: string; show: string[] };
  sched: { hello: string; bye: string; show: string[] };
}
export const COPY_SITE_ITEMS = [['address', '주소'], ['area', '평수'], ['door', '출입번호'], ['manager', '현장 담당자'], ['info', '현장 특이사항']] as const;
export const COPY_SCHED_ITEMS = [['days', '총 공정일수'], ...COPY_SITE_ITEMS, ['to', '받는 분 호칭'], ['link', '일정 모아보기 링크']] as const;
export const PROJX_COPY_DEFAULT: ProjxCopyConfig = {
  site: { hello: '안녕하세요. 현장 정보 보내드려요.', bye: '잘 부탁드려요.', show: ['address', 'area', 'door', 'manager', 'info'] },
  sched: { hello: '안녕하세요. 일정 보내드려요.', bye: '변동이 생기면 다시 알려드릴게요.', show: ['days', 'address', 'door', 'manager'] },
};

/** 공개 문의 폼 설정 (Setting 'inquiry.form'). 이름 · 연락처 · 동의는 늘 받는다 */
export const INQUIRY_FIELDS = [['address', '공사할 곳'], ['scope', '공사 범위'], ['area', '평수'], ['timing', '희망 시기'], ['budget', '예산'], ['message', '하고 싶은 공사']] as const;
export type InquiryField = (typeof INQUIRY_FIELDS)[number][0];
export type InquiryNeed = 'off' | 'on' | 'must';
export interface InquiryFormConfig {
  open: boolean;
  title: string;
  sub: string;
  done: string;
  fields: Record<InquiryField, InquiryNeed>;
}
export const INQUIRY_FORM_DEFAULT: InquiryFormConfig = {
  open: true,
  title: '상담 문의',
  sub: '남겨 주시면 담당자가 확인하고 연락드려요.',
  done: '담당자가 확인하고 남겨 주신 번호로 연락드릴게요.',
  fields: { address: 'on', scope: 'on', area: 'on', timing: 'on', budget: 'on', message: 'on' },
};

/**
 * 요청 체크: 카톡 · 문자 캡처에서 뽑은 손님 질문 · 요청과 처리 상태.
 * 상태 이름은 고객 페이지 '요청 처리 현황'에도 그대로 보인다
 */
export const ASK_STATUS = {
  NEW: '접수',
  CHECKING: '확인 중',
  DOING: '진행 중',
  DONE: '완료',
  HOLD: '보류',
} as const;
export type AskStatus = keyof typeof ASK_STATUS;
export const ASK_STATUS_KEYS = Object.keys(ASK_STATUS) as AskStatus[];
