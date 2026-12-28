import type { ExpenseStatus } from '@prisma/client';
import { MATERIAL_TRADE } from '@the-besir/shared';

/** 발주 줄에서 원본(마감재)과 견주는 값 */
export interface LineCore {
  name: string;
  brand: string;
  spec: string;
  unit: string;
  qty: number;
}

/**
 * 발주 줄. Expense.lines 에 둔다 (기존 OrderLine 의 ref · name · spec · unit · qty · cost 를 그대로 가져
 * 견적으로 발주 만들기 · 지출 화면이 읽던 모양과 어긋나지 않는다)
 */
export interface DealLine extends LineCore {
  ref: string;
  note: string;
  state: 'WAIT' | 'DONE';
  sub: boolean;
  /** VAT 별도 원가 단가 (견적으로 만든 발주에서 온 값, 직접 적은 줄은 0) */
  cost: number;
  /** 마감재에서 온 줄 */
  finishId?: string | null;
  /** 마감재에서 가져오거나 맞춘 때의 모습 (원본이 바뀌었는지 견준다) */
  snap?: LineCore | null;
}

/** 발주 탭에 보일 지출: 발주 요청 · 발주 완료, 또는 이 탭에서 만든 줄이 있는 것 */
export const isRound = (e: { status: ExpenseStatus; lines: unknown }) =>
  e.status === 'REQUESTED' ||
  e.status === 'ORDERED' ||
  (Array.isArray(e.lines) &&
    (e.lines as { state?: unknown }[]).some((l) => l && 'state' in l));

/** 입고 · 결제가 끝난 차수는 줄을 고치지 않는다 */
export const isLocked = (status: ExpenseStatus) =>
  status === 'RECEIVED' || status === 'PAID';

/** 지출 한 건의 줄. 줄이 없던 예전 지출은 품목 이름 한 줄로 본다 */
export function readLines(e: {
  id: string;
  item: string;
  status: ExpenseStatus;
  lines: unknown;
}): DealLine[] {
  const done = e.status !== 'REQUESTED';
  if (!Array.isArray(e.lines) || !e.lines.length)
    return [
      {
        ref: `item:${e.id}`,
        name: e.item,
        brand: '',
        spec: '',
        unit: '식',
        qty: 1,
        note: '',
        state: done ? 'DONE' : 'WAIT',
        sub: false,
        cost: 0,
        finishId: null,
        snap: null,
      },
    ];
  return (e.lines as Partial<DealLine>[]).map((l, i) => ({
    ref: l.ref || `line:${e.id}:${i}`,
    name: l.name ?? '',
    brand: l.brand ?? '',
    spec: l.spec ?? '',
    unit: l.unit ?? '개',
    qty: typeof l.qty === 'number' ? l.qty : 1,
    note: l.note ?? '',
    state: l.state ?? (done ? 'DONE' : 'WAIT'),
    sub: !!l.sub,
    cost: typeof l.cost === 'number' ? l.cost : 0,
    finishId: l.finishId ?? null,
    snap: l.snap ?? null,
  }));
}

/** 마감재 id → 들어가 있는 발주 자리 (뒤 차수가 앞 차수를 덮는다) */
export function finishOrderIndex(
  rounds: { id: string; item: string; status: ExpenseStatus; lines: unknown }[],
) {
  const m = new Map<
    string,
    { expenseId: string; status: ExpenseStatus; state: 'WAIT' | 'DONE' }
  >();
  for (const r of rounds)
    for (const l of readLines(r))
      if (l.finishId)
        m.set(l.finishId, {
          expenseId: r.id,
          status: r.status,
          state: l.state,
        });
  return m;
}

/** 지출 품목 이름: "목공 발주 · 천장 외 2건" (100자 안) */
export function roundTitle(trade: string, lines: { name: string }[]) {
  const head = lines[0]?.name ?? '품목 없음';
  const t = `${trade} 발주 · ${head}${lines.length > 1 ? ` 외 ${lines.length - 1}건` : ''}`;
  return t.slice(0, 100);
}

/** 줄 상태에 맞춘 차수 상태: 다 발주완료면 ORDERED, 대기가 있으면 REQUESTED */
export function roundStatus(
  now: ExpenseStatus,
  lines: Pick<DealLine, 'state'>[],
): ExpenseStatus {
  if (isLocked(now) || !lines.length) return now;
  return lines.every((l) => l.state === 'DONE') ? 'ORDERED' : 'REQUESTED';
}

/** 마감재 한 줄 → 발주 줄 값 */
export function finishCore(f: {
  name: string;
  spec: string | null;
  unit: string | null;
  qty: number | null;
  brand: string | null;
}): LineCore {
  return {
    name: f.name,
    brand: f.brand ?? '',
    spec: f.spec ?? '',
    unit: f.unit || '개',
    qty: f.qty ?? 1,
  };
}

export const sameCore = (a: LineCore, b: LineCore) =>
  a.name === b.name &&
  a.brand === b.brand &&
  a.spec === b.spec &&
  a.unit === b.unit &&
  a.qty === b.qty;

/** 바뀐 칸만 */
export function coreDiff(from: LineCore, to: LineCore): Partial<LineCore> {
  const out: Partial<LineCore> = {};
  for (const k of ['name', 'brand', 'spec', 'unit', 'qty'] as const)
    if (from[k] !== to[k]) (out as Record<string, unknown>)[k] = to[k];
  return out;
}

/** 마감재 분류 → 발주 공정 */
export const finishTrade = (category: string) =>
  MATERIAL_TRADE[category] ?? '기타·관리';
