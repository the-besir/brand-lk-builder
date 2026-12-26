/** 거래(견적 · 계약 · 마감재 · 발주)에서 서버와 화면이 같이 쓰는 모양 */

/** 견적 버전에 덧붙는 값. Estimate.externalRef.extra 에 둔다 */
export interface EstimateFee {
  name: string;
  /** 직접공사비에 곱하는 % */
  rate: number;
}
export interface EstimateExtra {
  /** 차수 이름 (없으면 'n차') */
  label?: string;
  /** 저장한 횟수. 두 사람이 같이 고칠 때 덮어쓰지 않게 본다 */
  rev?: number;
  /** 다른 차수로 바뀐 견적 */
  replaced?: boolean;
  /** 줄 단가에 부가세가 이미 들어 있다 */
  vatIn?: boolean;
  /** 단수 조정으로 깎는 금액 (부가세를 더하기 전) */
  cut?: number;
  /** 경비 · 요율 */
  fees?: EstimateFee[];
}
export const estimateExtra = (ref: unknown): EstimateExtra =>
  ((ref as { extra?: EstimateExtra } | null | undefined)?.extra ?? {}) as EstimateExtra;

/** 경비 · 요율 줄이 들어가는 공간 이름 */
export const FEE_SPACE = '경비 · 요율';
export const FEE_TRADE = '기타·관리';
export const FEE_PRESETS: EstimateFee[] = [
  { name: '일반관리비', rate: 5 },
  { name: '기업이윤', rate: 5 },
  { name: '설계비', rate: 3 },
  { name: '감리비', rate: 2 },
  { name: '산재보험료', rate: 3.7 },
  { name: '고용보험료', rate: 1 },
  { name: '퇴직공제부금', rate: 2.3 },
  { name: '산업안전보건관리비', rate: 2 },
  { name: '간접재료비', rate: 2 },
  { name: '간접노무비', rate: 5 },
  { name: '기타 경비', rate: 3 },
];

/** 이 화면에서 쓰는 견적 상태 네 가지. '대체됨'은 DB 상태가 아니라 덧붙는 값이다 */
export const DEAL_ESTIMATE_STATES = { DRAFT: '작성 중', SENT: '발송됨', CONTRACTED: '수주 확정', REPLACED: '대체됨' } as const;
export type DealEstimateState = keyof typeof DEAL_ESTIMATE_STATES;
export const dealEstimateState = (e: { status: string; externalRef?: unknown }): DealEstimateState =>
  e.status !== 'CONTRACTED' && estimateExtra(e.externalRef).replaced ? 'REPLACED' : (e.status as DealEstimateState);

/** 마감재 그룹. 가전 그룹은 모델 번호 · 치수 칸이 더 있다 */
export type FinishGroupKind = 'MAT' | 'APPL';
export interface FinishGroup {
  name: string;
  kind: FinishGroupKind;
}
export interface StandardItem {
  name: string;
  materialId?: string | null;
  category: string;
  trade?: string;
  brand?: string;
  spec?: string;
  unit?: string;
  qty?: number | null;
}
export interface StandardGroup extends FinishGroup {
  id: string;
  items: StandardItem[];
}
/** 마감재 한 줄에 덧붙는 값 */
export interface FinishExtra {
  brand?: string;
  model?: string;
  w?: number | null;
  d?: number | null;
  h?: number | null;
  photoId?: string | null;
}

/** 발주 품목 줄 상태 */
export const ORDER_LINE_STATE = { WAIT: '대기', DONE: '발주완료' } as const;
export type OrderLineState = keyof typeof ORDER_LINE_STATE;

/** 발주서 · 결제 문구의 인사말. {회사} · {현장} 을 바꿔 넣는다 */
export interface OrderCopyConfig {
  hello: string;
  bye: string;
  show: string[];
}
export const ORDER_COPY_ITEMS = [['address', '주소'], ['door', '출입번호'], ['manager', '현장 담당자'], ['needBy', '도착 희망일'], ['brand', '브랜드'], ['note', '비고']] as const;
export const ORDER_COPY_DEFAULT: OrderCopyConfig = {
  hello: '안녕하세요, {회사}입니다.\n아래 자재 발주 부탁드려요.',
  bye: '확인하시고 회신 부탁드려요. 감사합니다.',
  show: ['address', 'door', 'manager', 'needBy', 'brand', 'note'],
};
export const PAY_COPY_ITEMS = [['contract', '계약 금액'], ['paid', '받은 금액'], ['left', '남은 금액'], ['due', '예정일'], ['account', '입금 계좌'], ['vat', '공급가 · 부가세']] as const;
export const PAY_COPY_DEFAULT: OrderCopyConfig = {
  hello: '안녕하세요, {회사}입니다.\n{현장} 결제 안내드려요.',
  bye: '궁금한 점은 편하게 연락 주세요. 감사합니다.',
  show: ['contract', 'paid', 'left', 'due', 'account'],
};
