/**
 * 지출 관리 (메뉴 exp, 수플렉스식). 지출 · 수입 · 정산 · 손익보고가 같이 쓰는 값.
 * 금액은 원, 부가세 포함이 기본. 환불은 금액을 음수로 저장한다(화면에는 양수 + "환불").
 */

/** 부가세 구분 (Expense.vatType). 값이 없으면 '포함'으로 본다 */
export const SPEND_VAT = {
  포함: '부가세 포함',
  현금거래: '현금거래 (부가세 별도가)',
  없음: '부가세 없음',
} as const;
export type SpendVatKey = keyof typeof SPEND_VAT;
export const SPEND_VAT_KEYS = Object.keys(SPEND_VAT) as SpendVatKey[];
export const SPEND_VAT_SHORT: Record<SpendVatKey, string> = { 포함: 'VAT 포함', 현금거래: '현금거래', 없음: 'VAT 없음' };

/** 결제수단. 카드 별명은 카드 관리에서 따로 더한다 */
export const SPEND_METHODS = ['현금', '카드', '계좌이체', '기타'] as const;

/** 지출 종류의 긴 이름 */
export const SPEND_KIND_LABEL: Record<string, string> = { 자재: '자재비', 인건: '인건비', 외주: '외주비', 경비: '경비' };

/** 인건비 공제 */
export const SPEND_DEDUCT = {
  tax33: { label: '3.3% 원천징수', rate: 0.033 },
  employ09: { label: '일용직 고용보험 0.9%', rate: 0.009 },
} as const;
export type SpendDeductKey = keyof typeof SPEND_DEDUCT;
export const SPEND_DEDUCT_KEYS = Object.keys(SPEND_DEDUCT) as SpendDeductKey[];

/**
 * 인건비 공제 계산. 세금은 10원 아래를 버린다.
 * bear(세금 우리 부담)면 적은 금액을 실지급으로 보고 공제분만큼 지급총액을 올린다.
 */
export function spendDeduct(amount: number, type: SpendDeductKey, bear = false) {
  const rate = SPEND_DEDUCT[type].rate;
  if (bear) {
    const gross = Math.round(amount / (1 - rate) / 10) * 10;
    return { gross, tax: gross - amount, net: amount };
  }
  const tax = Math.floor((amount * rate) / 10) * 10;
  return { gross: amount, tax, net: amount - tax };
}

/** 부가세 포함 금액에서 공급가 · 세액 (포함일 때만 세액이 있다) */
export function spendVat(amount: number, vatType?: string | null) {
  if (vatType && vatType !== '포함') return { supply: amount, vat: 0 };
  const supply = Math.round(amount / 1.1);
  return { supply, vat: amount - supply };
}

/** 반복 지출 주기 */
export const SPEND_EVERY = { MONTHLY: '매월', N_MONTHS: 'N개월마다', YEARLY: '매년' } as const;
export type SpendEveryKey = keyof typeof SPEND_EVERY;
export const SPEND_EVERY_KEYS = Object.keys(SPEND_EVERY) as SpendEveryKey[];

/** 그 달에 그 날이 없으면 말일 */
export function spendClampDay(year: number, month1: number, day: number) {
  const last = new Date(Date.UTC(year, month1, 0)).getUTCDate();
  const d = Math.min(Math.max(1, day), last);
  return `${year}-${String(month1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** 다음 나갈 날 */
export function spendNextOn(from: string, every: string, months: number, day: number) {
  const y = Number(from.slice(0, 4));
  const m = Number(from.slice(5, 7));
  const step = every === 'YEARLY' ? 12 : every === 'N_MONTHS' ? Math.max(1, months) : 1;
  const t = y * 12 + (m - 1) + step;
  return spendClampDay(Math.floor(t / 12), (t % 12) + 1, day);
}

/** 나눠 내는 회차 기본 이름 */
export const SPEND_ROUNDS = ['선금', '중도금', '잔금'] as const;

/** 수입(기타수입) */
export const INCOME_METHODS = ['현금', '계좌이체', '카드'] as const;
export const INCOME_VAT = ['없음', '포함', '별도'] as const;
export const INCOME_EVIDENCE = ['전자세금계산서', '현금영수증', '발급안함'] as const;
export const INCOME_CATS_DEFAULT = ['기타수입', '이자 · 환급', '자재 되팔기', '소개 수수료'] as const;

/** 정산: 공정이 예산을 넘은 까닭 */
export const SETTLE_OVER_TAGS = ['고객 변경', '우리 실수', '단가 상승', '범위 추가'] as const;

/** 엑셀로 한 번에 등록할 때 양식의 칸 */
export const SPEND_SHEET_COLS = ['날짜', '현장', '공정', '종류', '거래처', '내역', '금액', '부가세 구분', '결제수단', '계좌', '메모'] as const;

/** 지출이 결제까지 끝났는지: 화면에는 결제 대기 ↔ 확인 두 가지로만 보인다 */
export const spendPaid = (status: string) => status === 'PAID';
