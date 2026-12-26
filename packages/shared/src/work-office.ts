/**
 * 사무실(팀 일정 · 할 일 · 연차 · 회사 메모) 공용 상수.
 * 서버 server/src/work/office.* 와 화면 admin/src/components/office-* 가 같이 쓴다.
 */

import { KR_HOLIDAYS } from './work-board';

/** 일정 알림. 시간을 넣은 일정에만 고를 수 있다 */
export const OFFICE_ALARMS = {
  AT: '정시',
  M10: '10분 전',
  M30: '30분 전',
  H1: '1시간 전',
  H1_30: '1시간 30분 전',
  H2: '2시간 전',
  H3: '3시간 전',
  D1: '하루 전',
} as const;
export type OfficeAlarmKey = keyof typeof OFFICE_ALARMS;
export const OFFICE_ALARM_KEYS = Object.keys(OFFICE_ALARMS) as OfficeAlarmKey[];

/** 반복. 기간 일정과는 같이 쓰지 못한다 */
export const OFFICE_REPEATS = {
  WEEKLY: '매주',
  BIWEEKLY: '격주 (2주마다)',
  MONTHLY: '매월',
  YEARLY: '매년',
} as const;
export type OfficeRepeatKey = keyof typeof OFFICE_REPEATS;
export const OFFICE_REPEAT_KEYS = Object.keys(OFFICE_REPEATS) as OfficeRepeatKey[];
/** 반복 종료일: 기본 3개월 뒤, 최대 12개월 */
export const OFFICE_REPEAT_DEFAULT_MONTHS = 3;
export const OFFICE_REPEAT_MAX_MONTHS = 12;

/** 반차 · 반반차 고르기 (태그 · 차감 일수 · 제목) */
export const LEAVE_PARTS = [
  { key: 'AM_HALF', tag: '반차', days: 0.5, label: '오전 반차' },
  { key: 'PM_HALF', tag: '반차', days: 0.5, label: '오후 반차' },
  { key: 'AM_QUARTER', tag: '반반차', days: 0.25, label: '오전 반반차' },
  { key: 'PM_QUARTER', tag: '반반차', days: 0.25, label: '오후 반반차' },
] as const;
/** 연차에서 빠지는 태그 */
export const LEAVE_TAGS = ['연차', '반차', '반반차'] as const;
export const isLeaveTag = (t: string | null | undefined) => !!t && (LEAVE_TAGS as readonly string[]).includes(t);

/** 할 일 공개 범위. 담당으로 지정된 사람은 범위와 상관없이 본다 */
export const TODO_VISIBILITY = {
  ALL: { label: '전체 공유', desc: '회사 사람 모두가 봐요' },
  EXEC: { label: '대표 · 총괄만', desc: '대표와 총괄매니저만 봐요' },
  ME: { label: '나만 보기', desc: '나와 담당자만 봐요' },
} as const;
export type TodoVisibilityKey = keyof typeof TODO_VISIBILITY;
export const TODO_VISIBILITY_KEYS = Object.keys(TODO_VISIBILITY) as TodoVisibilityKey[];

/** 연차 기준 */
export const LEAVE_BASIS = {
  FISCAL: { label: '회계연도 기준', desc: '모두 1월 1일에 새로 받아요. 기본 15일이고, 사람마다 고칠 수 있어요.' },
  JOIN: { label: '입사일 기준', desc: '사람마다 입사한 날을 기준으로 받아요. 1년이 안 되면 한 달에 하루, 1년부터 15일, 그 뒤 2년마다 하루씩 늘어요(최대 25일).' },
  MANUAL: { label: '직접 입력', desc: '회사가 사람마다 일수를 적어요. 적지 않은 사람은 0일이에요.' },
} as const;
export type LeaveBasisKey = keyof typeof LEAVE_BASIS;
export const LEAVE_BASIS_KEYS = Object.keys(LEAVE_BASIS) as LeaveBasisKey[];
export const LEAVE_DEFAULT_DAYS = 15;

/**
 * 입사일 기준 그 해 연차. 입사일이 없으면 null.
 * 그 해 1월 1일에 근속 1년이 안 됐으면 그 해에 채우는 달 수(최대 11), 1년 이상이면 15 + 2년마다 1 (최대 25).
 */
export function leaveByJoin(joinedOn: string | null | undefined, year: number): number | null {
  if (!joinedOn) return null;
  const jy = Number(joinedOn.slice(0, 4));
  const jm = Number(joinedOn.slice(5, 7));
  if (jy > year) return 0;
  const months = (year - jy) * 12 + (12 - jm); // 그 해 말까지 채운 달
  const yearsAtStart = year - jy - (jm > 1 || Number(joinedOn.slice(8, 10)) > 1 ? 1 : 0);
  if (yearsAtStart < 1) return Math.max(0, Math.min(11, months));
  return Math.min(25, LEAVE_DEFAULT_DAYS + Math.floor((yearsAtStart - 1) / 2));
}

/** 공휴일. 현장 일정과 같은 표(work-board 의 KR_HOLIDAYS)를 쓴다. 달력에 빨간 날로 보이고 연차 계산에서 빠진다 */
export const HOLIDAYS = KR_HOLIDAYS;

/** 쉬는 날(토 · 일 · 공휴일)인지. 'YYYY-MM-DD' */
export const isRestDay = (d: string) => {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return w === 0 || w === 6 || d in HOLIDAYS;
};

/** 회사 메모 폴더 없음 */
export const MEMO_NO_FOLDER = '바탕화면';

/**
 * 글로 적은 시간을 'HH:MM' 으로. "1013" → 10:13, "2시반" → 14:30, "오후 3" → 15:00, "14:00" → 14:00.
 * 오전 · 오후를 안 적은 1~6시는 오후로 본다. 읽지 못하면 null.
 */
export function parseTimeText(raw: string): string | null {
  const s = raw.replace(/\s+/g, '');
  if (!s) return null;
  const pm = /오후|pm|p\.m/i.test(s);
  const am = /오전|am|a\.m/i.test(s);
  const t = s.replace(/오후|오전|pm|am|p\.m\.?|a\.m\.?/gi, '');
  let h: number;
  let m = 0;
  let x: RegExpMatchArray | null;
  if ((x = t.match(/^(\d{1,2})[:.](\d{2})$/))) {
    h = Number(x[1]);
    m = Number(x[2]);
  } else if ((x = t.match(/^(\d{1,2})시(?:(\d{1,2})분?|(반))?$/))) {
    h = Number(x[1]);
    m = x[3] ? 30 : x[2] ? Number(x[2]) : 0;
  } else if ((x = t.match(/^(\d{3,4})$/))) {
    h = Number(x[1].slice(0, -2));
    m = Number(x[1].slice(-2));
  } else if ((x = t.match(/^(\d{1,2})$/))) {
    h = Number(x[1]);
  } else return null;
  if (pm && h < 12) h += 12;
  else if (am && h === 12) h = 0;
  else if (!am && !pm && h >= 1 && h <= 6 && !/^\d{3,4}$|[:.]/.test(t)) h += 12;
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
