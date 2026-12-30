import type { ShareData } from './data';

/**
 * 고객 페이지 머리말의 진행 상황 (수플렉스 고객 페이지 모양, 기간은 공정 기준).
 * - 기간: 고객에게 보이는 공정의 첫 시작일 ~ 마지막 끝날. 결제일 · 주요 일정은 넣지 않는다
 *   (수플렉스는 넣지만, 착공 전에 '진행 29%' · 잔금일까지 'D-44' 처럼 보여 2026-12-28 에 빼기로 함).
 *   공정이 하나도 없으면 공사 기간(착공 ~ 준공 예정).
 * - 진행 %: 기간 첫날부터 오늘까지 지난 날 ÷ 기간 전체 날. 준공 뒤(완료 · A/S)는 100%.
 * - D-day: 준공 예정일(현장 준공일)까지 남은 날. 준공일이 없으면 기간 마지막 날(마감)까지.
 * - 오늘 문구: 오늘에 걸친 공정과 그 공정의 며칠째인지.
 */
export interface Progress {
  from: string;
  to: string;
  pct: number;
  /** 마감까지 남은 날. 지났으면 음수 */
  dday: number;
}

const day = (v: string) => Date.parse(`${v.slice(0, 10)}T00:00:00Z`) / 86_400_000;
const gap = (a: string, b: string) => Math.round(day(b) - day(a));
const finished = (s: ShareData['project']['status']) => s === 'COMPLETED' || s === 'AFTER_SERVICE';

export function progressOf(d: ShareData, today: string): Progress | null {
  // 공정은 서버가 콘솔의 '보일 기간' 안의 것만 준다
  const all: string[] = [];
  for (const t of d.tasks ?? []) all.push(t.startDate.slice(0, 10), t.endDate.slice(0, 10));
  all.sort();
  const from = all[0] ?? d.project.startDate?.slice(0, 10) ?? null;
  const to = all[all.length - 1] ?? d.project.endDate?.slice(0, 10) ?? null;
  if (!from || !to || to < from) return null;
  const total = gap(from, to);
  const pct = finished(d.project.status)
    ? 100
    : total <= 0
      ? today >= from ? 100 : 0
      : Math.min(100, Math.max(0, Math.floor((gap(from, today) / total) * 100)));
  return { from, to, pct, dday: gap(today, to) };
}

/** 오른쪽 위 배지. 마감이 지났으면 없음 */
export function ddayLabel(d: ShareData, p: Progress | null, today: string) {
  if (finished(d.project.status)) return '준공 완료';
  const end = d.project.endDate?.slice(0, 10);
  const left = end ? gap(today, end) : p?.dday;
  if (left == null || left < 0) return null;
  return left === 0 ? '준공 D-DAY' : `준공까지 D-${left}`;
}

/** "최민우 고객님, 오늘은 도배 1일차입니다" */
export function todayLine(d: ShareData, p: Progress | null, today: string) {
  const who = d.project.customerName ? `${d.project.customerName} 고객님` : '고객님';
  if (finished(d.project.status)) return `${who}, 공사를 모두 마쳤습니다`;
  if (p && today < p.from) return `${who}, 공사 시작까지 ${gap(today, p.from)}일 남았습니다`;
  const now = (d.tasks ?? []).filter((t) => t.startDate.slice(0, 10) <= today && today <= t.endDate.slice(0, 10));
  if (now.length) {
    const parts = [...new Map(now.map((t) => [t.name || t.trade, gap(t.startDate, today) + 1])).entries()];
    const shown = parts.slice(0, 2).map(([n, k]) => `${n} ${k}일차`).join(' · ');
    return `${who}, 오늘은 ${shown}${parts.length > 2 ? ` 외 ${parts.length - 2}건` : ''}입니다`;
  }
  if (p && today > p.to) return `${who}, 공사 마무리 중입니다`;
  return `${who}, 오늘은 작업이 없는 날입니다`;
}
