import {
  LEAVE_DEFAULT_DAYS,
  isRestDay,
  leaveByJoin,
  type LeaveBasisKey,
} from '@the-besir/shared';

/** 사무실 화면의 날짜 계산. DB 를 모르는 순수 함수만 둔다 (office-calc.spec.ts) */

const z = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) =>
  `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
const at = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);

export const addDays = (s: string, n: number) => {
  const d = at(s);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
};

/** n 달 뒤 같은 날 (그 달에 없는 날이면 그 달 마지막 날) */
export const addMonths = (s: string, n: number) => {
  const d = at(s);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(
    Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0),
  ).getUTCDate();
  t.setUTCDate(Math.min(d.getUTCDate(), last));
  return ymd(t);
};

export interface RepeatRule {
  date: string;
  endDate: string | null;
  repeat: string | null;
  repeatUntil: string | null;
}

/** 반복 n 번째 날 */
const nth = (r: RepeatRule, i: number) => {
  switch (r.repeat) {
    case 'WEEKLY':
      return addDays(r.date, 7 * i);
    case 'BIWEEKLY':
      return addDays(r.date, 14 * i);
    case 'MONTHLY':
      return addMonths(r.date, i);
    case 'YEARLY':
      return addMonths(r.date, 12 * i);
    default:
      return i === 0 ? r.date : null;
  }
};

/**
 * 일정이 [from, to] 에 걸치는 날들(시작일). 반복이 아니면 기간이 걸치면 하나.
 * 반복 일정은 repeatUntil(포함)까지 펼친다. 끝없는 반복을 막으려고 최대 500번.
 */
export function occurrences(r: RepeatRule, from: string, to: string) {
  if (!r.repeat) {
    const end = r.endDate ?? r.date;
    return r.date <= to && end >= from ? [r.date] : [];
  }
  const out: string[] = [];
  const until = r.repeatUntil && r.repeatUntil < to ? r.repeatUntil : to;
  for (let i = 0; i < 500; i++) {
    const d = nth(r, i);
    if (!d || d > until) break;
    if (d >= from) out.push(d);
  }
  return out;
}

/** 두 날 사이(포함) 일하는 날 수 (토 · 일 · 공휴일 빼고) */
export function workDays(from: string, to: string) {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (!isRestDay(d)) n++;
  return n;
}

/**
 * 연차 일정 하나가 그 해에 쓰는 일수. 기간 연차(연차 · 3일)는 일하는 날마다 leaveDays.
 * 하루짜리는 쉬는 날에 넣었어도 그대로 센다(직접 넣은 것이니까).
 */
export function leaveUse(
  leaveDays: number,
  date: string,
  endDate: string | null,
  year: number,
) {
  const y0 = `${year}-01-01`;
  const y1 = `${year}-12-31`;
  if (!endDate || endDate === date)
    return date >= y0 && date <= y1 ? leaveDays : 0;
  const a = date < y0 ? y0 : date;
  const b = endDate > y1 ? y1 : endDate;
  if (a > b) return 0;
  return leaveDays * workDays(a, b);
}

/**
 * 그 해 부여 일수. 직접 정한 값(manual)이 있으면 그것.
 * 입사일 기준인데 입사일이 없으면 0 으로 두고 needJoin 을 켠다.
 */
export function leaveGrant(
  basis: LeaveBasisKey,
  joinedOn: string | null,
  year: number,
  manual: number | null,
) {
  if (manual != null) return { granted: manual, manual: true, needJoin: false };
  if (basis === 'FISCAL')
    return { granted: LEAVE_DEFAULT_DAYS, manual: false, needJoin: false };
  if (basis === 'MANUAL') return { granted: 0, manual: false, needJoin: false };
  const j = leaveByJoin(joinedOn, year);
  return { granted: j ?? 0, manual: false, needJoin: j == null };
}

/** 'HH:MM' 인지 */
export const isTime = (s: string | null | undefined): s is string =>
  !!s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
