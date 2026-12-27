import { ForbiddenException } from '@nestjs/common';
import type { Access } from '@prisma/client';
import {
  BOARD_COLOR_STYLE_KEYS,
  BOARD_COLORS_DEFAULT,
  BOARD_COPY_DEFAULT,
  BOARD_COPY_ITEMS,
  BOARD_FONT_MAX,
  BOARD_FONT_MIN,
  BOARD_NOTICE_DEFAULT,
  BOARD_TEXT_TONES,
  KR_HOLIDAYS,
  NOISE_KEYS,
  PROJECT_COLORS,
  PROJECT_STATE_KEYS,
  PROJECT_STATES,
  SCHEDULE_OFF_DAYS,
  type BoardColors,
  type BoardCopy,
  type BoardCopyItem,
  type BoardNotice,
  type BoardPrefs,
  type NoiseKey,
  type ProjectStatusKey,
} from '@the-besir/shared';
import type { AuthUser } from '../../auth/auth.types';

/** 일정판이 쓰는 순수 계산 (날짜 · 마감 · 설정 다듬기 · 권한). DB 를 만지지 않아 단위 시험이 쉽다 */

export const DAY_MS = 86_400_000;
export const ymd = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : null;
export const addDays = (v: string, n: number) =>
  new Date(Date.parse(`${v.slice(0, 10)}T00:00:00Z`) + n * DAY_MS)
    .toISOString()
    .slice(0, 10);
export const diffDays = (a: string, b: string) =>
  Math.round(
    (Date.parse(`${b.slice(0, 10)}T00:00:00Z`) -
      Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) /
      DAY_MS,
  );

/** 쉬는 날: 공정표 휴무 요일(일요일) 또는 공휴일 */
export const isOffDay = (v: string) =>
  SCHEDULE_OFF_DAYS.includes(
    new Date(`${v.slice(0, 10)}T00:00:00Z`).getUTCDay(),
  ) || !!KR_HOLIDAYS[v.slice(0, 10)];

/** 쉬는 날이면 다음 작업일로 */
export function nextWorkDay(v: string) {
  let d = v.slice(0, 10);
  for (let i = 0; i < 60 && isOffDay(d); i++) d = addDays(d, 1);
  return d;
}

export interface Span {
  id: string;
  startDate: string;
  endDate: string;
}
/**
 * 뒤 공정 밀기: 기간(일수)은 그대로 두고 delta 일만큼 옮긴다.
 * 뒤로 미는 쪽(delta > 0)이면 시작일이 쉬는 날(일요일 · 공휴일)에 걸리지 않게 다음 작업일로 넘긴다.
 */
export function pushSpans(list: Span[], delta: number): Span[] {
  if (!delta) return list.map((x) => ({ ...x }));
  return list.map((x) => {
    const len = diffDays(x.startDate, x.endDate);
    const moved = addDays(x.startDate, delta);
    const s = delta > 0 ? nextWorkDay(moved) : moved;
    return { id: x.id, startDate: s, endDate: addDays(s, len) };
  });
}

/* ───────── 체크리스트 마감 ───────── */

export type DueBase = 'START' | 'END';
export interface DueRow {
  dueDate: Date | null;
  dueTaskId: string | null;
  dueOffset: number | null;
  dueBase: string | null;
}
export interface DueTask {
  id: string;
  name: string;
  startDate: Date | string;
  endDate: Date | string;
}
const asYmd = (v: Date | string) =>
  typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10);

/** 계산된 마감일: 공정 연동이면 그 공정의 첫날 · 마지막날 + offset 일(달력 일수), 아니면 고정 날짜 */
export function dueOf(row: DueRow, task: DueTask | null | undefined) {
  if (row.dueTaskId && task) {
    const base = row.dueBase === 'END' ? task.endDate : task.startDate;
    return addDays(asYmd(base), row.dueOffset ?? 0);
  }
  return ymd(row.dueDate);
}

/* ───────── 현장 상태 ───────── */

/** 화면 상태 키(쉼표) → 저장된 status 값들. 비었거나 모르는 값뿐이면 null(전부) */
export function statusesOf(
  states: string | undefined,
): ProjectStatusKey[] | null {
  const keys = (states ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is (typeof PROJECT_STATE_KEYS)[number] =>
      (PROJECT_STATE_KEYS as readonly string[]).includes(s),
    );
  if (!keys.length) return null;
  return keys.flatMap((k) => [...PROJECT_STATES[k].keys]);
}

/* ───────── 설정 다듬기 (저장 전에 모르는 값 · 이상한 값을 걸러 낸다) ───────── */

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const colorIdx = (v: unknown) =>
  typeof v === 'number' &&
  Number.isInteger(v) &&
  v >= 0 &&
  v < PROJECT_COLORS.length
    ? v
    : null;
const pickIdxMap = (v: unknown) => {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    const i = colorIdx(x);
    if (i != null && k.length <= 80) out[k] = i;
  }
  return out;
};
const styleOf = (v: unknown, fb: BoardColors['style']) =>
  (BOARD_COLOR_STYLE_KEYS as unknown[]).includes(v)
    ? (v as BoardColors['style'])
    : fb;
const toneOf = (v: unknown, fb: BoardColors['text']) =>
  Object.keys(BOARD_TEXT_TONES).includes(v as string)
    ? (v as BoardColors['text'])
    : fb;
const shapeOf = (v: unknown, fb: 'FILL' | 'LINE') =>
  v === 'FILL' || v === 'LINE' ? v : fb;

export function cleanColors(v: unknown): BoardColors {
  const d = BOARD_COLORS_DEFAULT;
  const c = isObj(v) ? v : {};
  const out: BoardColors = {
    style: styleOf(c.style, d.style),
    text: toneOf(c.text, d.text),
    quoting: shapeOf(c.quoting, d.quoting),
    planned: shapeOf(c.planned, d.planned),
    trades: pickIdxMap(c.trades),
    users: pickIdxMap(c.users),
    office: colorIdx(c.office) ?? d.office,
    pay: colorIdx(c.pay) ?? d.pay,
    as: colorIdx(c.as) ?? d.as,
  };
  if (isObj(c.axes)) {
    const axes: NonNullable<BoardColors['axes']> = {};
    for (const k of ['trade', 'team'] as const) {
      const a = c.axes[k];
      if (isObj(a))
        axes[k] = {
          style: styleOf(a.style, out.style),
          text: toneOf(a.text, out.text),
        };
    }
    if (Object.keys(axes).length) out.axes = axes;
  }
  return out;
}

export function cleanCopy(v: unknown): BoardCopy {
  const c = isObj(v) ? v : {};
  const str = (x: unknown, fb: string) =>
    typeof x === 'string' ? x.slice(0, 500) : fb;
  const keys = Object.keys(BOARD_COPY_ITEMS);
  return {
    greeting: str(c.greeting, BOARD_COPY_DEFAULT.greeting),
    closing: str(c.closing, BOARD_COPY_DEFAULT.closing),
    items: Array.isArray(c.items)
      ? ([...new Set(c.items)].filter((x) =>
          keys.includes(x as string),
        ) as BoardCopyItem[])
      : BOARD_COPY_DEFAULT.items,
  };
}

export function cleanNotice(v: unknown): BoardNotice {
  const c = isObj(v) ? v : {};
  const noise: Record<string, NoiseKey> = {};
  if (isObj(c.noise))
    for (const [k, x] of Object.entries(c.noise))
      if ((NOISE_KEYS as unknown[]).includes(x) && k.length <= 60)
        noise[k] = x as NoiseKey;
  return {
    greeting:
      typeof c.greeting === 'string'
        ? c.greeting.slice(0, 1000)
        : BOARD_NOTICE_DEFAULT.greeting,
    noise,
  };
}

/** 보기 설정: 아는 칸만, 타입이 맞는 값만 남긴다 */
export function cleanPrefs(v: unknown): Partial<BoardPrefs> {
  const p = isObj(v) ? v : {};
  const out: Partial<BoardPrefs> = {};
  const strs = (x: unknown, max: number) =>
    Array.isArray(x)
      ? x
          .filter((s): s is string => typeof s === 'string' && s.length <= 80)
          .slice(0, max)
      : null;
  const states = strs(p.states, 10);
  if (states)
    out.states = states.filter((s) =>
      (PROJECT_STATE_KEYS as readonly string[]).includes(s),
    );
  if (typeof p.font === 'number' && Number.isFinite(p.font))
    out.font = Math.min(
      BOARD_FONT_MAX,
      Math.max(BOARD_FONT_MIN, Math.round(p.font)),
    );
  if (p.colorBy === 'project' || p.colorBy === 'owner') out.colorBy = p.colorBy;
  if (p.joinText === 'center' || p.joinText === 'start')
    out.joinText = p.joinText;
  if (p.weekStart === 0 || p.weekStart === 1) out.weekStart = p.weekStart;
  if (p.span === 'today' || p.span === 'month') out.span = p.span;
  if (p.listSpan === 'today' || p.listSpan === 'week')
    out.listSpan = p.listSpan;
  if (p.timeline === 'line' || p.timeline === 'stairs')
    out.timeline = p.timeline;
  if (typeof p.tab === 'string' && p.tab.length <= 30) out.tab = p.tab;
  for (const k of [
    'join',
    'align',
    'showProject',
    'showTags',
    'others',
    'mono',
  ] as const)
    if (typeof p[k] === 'boolean') out[k] = p[k];
  const order = strs(p.order, 500);
  if (order) out.order = order;
  if (p.filter === null) out.filter = null;
  else if (isObj(p.filter))
    out.filter = {
      managers: strs(p.filter.managers, 100) ?? [],
      trades: strs(p.filter.trades, 100) ?? [],
      vendors: strs(p.filter.vendors, 200) ?? [],
    };
  return out;
}

/* ───────── 권한 ───────── */

const RANK: Record<Access, number> = { NONE: 0, READ: 1, WRITE: 2 };
/** 메뉴 여럿 중 하나라도 level 이상이면 통과 (대표 · 운영자는 늘 WRITE) */
export function mustAccess(u: AuthUser, menus: string[], level: Access) {
  const ok = menus.some((m) => RANK[u.access[m] ?? 'NONE'] >= RANK[level]);
  if (!ok)
    throw new ForbiddenException(
      level === 'WRITE' ? '고칠 권한이 없어요.' : '볼 권한이 없어요.',
    );
}
