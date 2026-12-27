import {
  SPEND_DEDUCT,
  spendClampDay,
  spendDeduct,
  spendNextOn,
  type SpendDeductKey,
} from '@the-besir/shared';

/** 지출 관리에서 같이 쓰는 돈 셈 (순수 함수, 테스트 대상) */

/** 부가세 포함 금액에서 공급가 · 세액. 구분이 '포함'(또는 비어 있음)일 때만 세액이 있다 */
export function vatPart(amount: number, vatType?: string | null) {
  if (vatType && vatType !== '포함') return { supply: amount, vat: 0 };
  const supply = Math.round(amount / 1.1);
  return { supply, vat: amount - supply };
}

/** 공급가액 기준 보기면 공급가로, 아니면 그대로 */
export const supplyOf = (
  on: boolean,
  amount: number,
  vatType?: string | null,
) => (on ? vatPart(amount, vatType).supply : amount);

export interface MoneyIn {
  amount: number;
  kind: string;
  deduct?: string | null;
  bear?: boolean;
  refund?: boolean;
}
export interface MoneyOut {
  /** 저장할 금액 (지급 총액, 환불이면 음수) */
  stored: number;
  gross: number;
  tax: number;
  net: number;
  deduct: SpendDeductKey | null;
}

const isDeduct = (v: string | null | undefined): v is SpendDeductKey =>
  !!v && v in SPEND_DEDUCT;

/**
 * 인건비 공제와 환불을 반영한 금액.
 * - 새로 적을 때(create): 세금 우리 부담(bear)이면 적은 금액을 실지급으로 보고 총액을 올린다(spendDeduct)
 * - 고칠 때(edit): 화면이 지급 총액을 보내므로 총액에서 세금을 다시 뗀다
 */
export function spendMoney(x: MoneyIn, mode: 'create' | 'edit'): MoneyOut {
  const base = Math.abs(Math.round(x.amount));
  const deduct = x.kind === '인건' && isDeduct(x.deduct) ? x.deduct : null;
  let gross = base;
  let tax = 0;
  let net = base;
  if (deduct) {
    if (mode === 'create' || !x.bear) {
      const r = spendDeduct(base, deduct, mode === 'create' && !!x.bear);
      gross = r.gross;
      tax = r.tax;
      net = r.net;
    } else {
      // 총액에서 거꾸로: 실지급 = 총액 × (1 − 세율), 10원 단위
      const rate = SPEND_DEDUCT[deduct].rate;
      net = Math.round((base * (1 - rate)) / 10) * 10;
      tax = base - net;
    }
  }
  return { stored: x.refund ? -gross : gross, gross, tax, net, deduct };
}

/** 작업자 한 사람의 지급 총액 (일당 × 일수 + (식대 + 교통비) × 일수) */
export const workerGross = (w: {
  days: number;
  rate: number;
  meal: number;
  fare: number;
}) => Math.round(w.days * w.rate) + Math.round((w.meal + w.fare) * w.days);

/**
 * 반복 지출: start 부터 today 까지(포함) 나갈 날들과 그다음 날.
 * endOn 을 넘으면 멈춘다. 한 번에 최대 120회까지만 만든다(잘못 적은 시작일로 수천 건이 생기지 않게)
 */
export function recurringDue(
  start: string,
  every: string,
  months: number,
  day: number,
  today: string,
  endOn: string | null,
) {
  const due: string[] = [];
  let d = spendClampDay(
    Number(start.slice(0, 4)),
    Number(start.slice(5, 7)),
    day,
  );
  // 시작일보다 앞선 날로 잡히면(31일 → 말일 등) 다음 회차부터
  if (d < start) d = spendNextOn(d, every, months, day);
  while (d <= today && (!endOn || d <= endOn) && due.length < 120) {
    due.push(d);
    d = spendNextOn(d, every, months, day);
  }
  const next = endOn && d > endOn ? null : d;
  return { due, next };
}

/** 회차로 나누기: 합계를 비율대로 1,000원 단위로 나누고 남는 돈은 마지막 회차에 */
export function splitRounds(total: number, ratios: number[]) {
  const parts = ratios.map((r) => Math.floor((total * r) / 1000) * 1000);
  parts[parts.length - 1] += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}

/** 백분율 (분모가 없으면 null) */
export const pct = (a: number, b: number) =>
  b ? Math.round((a / b) * 100) : null;
/** 이익률 (소수 한 자리) */
export const margin = (profit: number, base: number) =>
  base ? Math.round((profit / base) * 1000) / 10 : null;

/** 수금 회차 상태: 다 받음 · 일부 · 기한 지남 · 예정 */
export function roundState(
  amount: number,
  paid: number,
  due: string | null,
  today: string,
) {
  if (paid >= amount && amount > 0) return 'PAID';
  if (due && due < today) return 'OVERDUE';
  if (paid > 0) return 'PARTIAL';
  return 'DUE';
}

/** 두 날짜(YYYY-MM-DD) 사이 날 수 */
export const daysBetween = (a: string, b: string) =>
  Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() -
      new Date(`${a}T00:00:00Z`).getTime()) /
      86_400_000,
  );

/** 기간 안인지 (from · to 가 없으면 열린 쪽) */
export const inRange = (
  d: string | null | undefined,
  from?: string,
  to?: string,
) => !!d && (!from || d >= from) && (!to || d <= to);
