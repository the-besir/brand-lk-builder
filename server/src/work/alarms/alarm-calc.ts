import { ALERT_KINDS, type AlertGroupKey } from '@the-besir/shared';

/** 미리 알림 시각 계산. DB 를 모르는 순수 함수만 둔다 (alarm-calc.spec.ts) */

/** OFFICE_ALARMS 키마다 시작 몇 분 전에 알리는지 */
export const ALARM_BEFORE_MIN: Record<string, number> = {
  AT: 0,
  M10: 10,
  M30: 30,
  H1: 60,
  H1_30: 90,
  H2: 120,
  H3: 180,
  D1: 1440,
};

/** 시작 시각이 없으면 이 시각에 시작하는 것으로 본다 (현장 일정 화면 안내와 같다) */
export const DEFAULT_START = '09:00';

/** 서버가 잠깐 꺼져 있었을 때 늦게라도 보내는 한도 */
export const GRACE_MS = 30 * 60_000;

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 'YYYY-MM-DD' + 'HH:MM'(한국 시각) 을 실제 시각으로 */
export function kstAt(date: string, time: string | null | undefined) {
  const t = time && HM.test(time) ? time : DEFAULT_START;
  return new Date(`${date.slice(0, 10)}T${t}:00+09:00`);
}

/** 한국 날짜 'YYYY-MM-DD' */
export const kstYmd = (d: Date) =>
  new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 알림 키가 맞지 않으면 null */
export function fireAt(start: Date, alarm: string | null | undefined) {
  if (!alarm || !(alarm in ALARM_BEFORE_MIN)) return null;
  return new Date(start.getTime() - ALARM_BEFORE_MIN[alarm] * 60_000);
}

/**
 * 지금 보낼 때인지. 보낼 시각이 지났고 GRACE_MS 안이어야 한다.
 * '정시'가 아니면 일정이 시작한 뒤에는 보내지 않는다 ('10분 전' 알림이 시작 뒤에 오지 않게).
 */
export function isDue(
  start: Date,
  alarm: string | null | undefined,
  now: Date,
) {
  const at = fireAt(start, alarm);
  if (!at) return false;
  const t = now.getTime();
  const until = Math.min(
    at.getTime() + GRACE_MS,
    alarm === 'AT' ? start.getTime() + GRACE_MS : start.getTime(),
  );
  return t >= at.getTime() && t < until;
}

/** 알림 종류가 들어 있는 묶음 (알림 설정에서 켜고 끄는 단위). 없으면 늘 온다 */
export function alertGroupOf(kind: string): AlertGroupKey | null {
  for (const [g, kinds] of Object.entries(ALERT_KINDS))
    if (kinds.includes(kind)) return g as AlertGroupKey;
  return null;
}

/** 시작 시각 안내 문구: '12월 28일 (월) 오전 9:00' */
export function startLabel(start: Date) {
  const k = new Date(start.getTime() + 9 * 3600_000);
  const h = k.getUTCHours();
  const m = String(k.getUTCMinutes()).padStart(2, '0');
  const wd = '일월화수목금토'[k.getUTCDay()];
  const ap = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 (${wd}) ${ap} ${h12}:${m}`;
}

/** 언제 시작하는지: '지금' · '내일' · '1시간 30분 뒤' */
export function beforeLabel(alarm: string) {
  const n = ALARM_BEFORE_MIN[alarm] ?? 0;
  if (n === 0) return '지금';
  if (n === 1440) return '내일';
  if (n % 60 === 0) return `${n / 60}시간 뒤`;
  if (n > 60) return `${Math.floor(n / 60)}시간 ${n % 60}분 뒤`;
  return `${n}분 뒤`;
}
