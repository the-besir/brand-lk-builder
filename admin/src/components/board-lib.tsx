'use client';

import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import {
  BOARD_PREFS_DEFAULT,
  axisTone,
  boardSwatch,
  projectColorIdx,
  tradeColorIdx,
  userColorIdx,
  type BoardColors,
  type BoardCopy,
  type BoardNotice,
  type BoardPrefs,
  type BoardTrade,
  type ProjectStateKey,
  type ProjectStatusKey,
} from '@the-besir/shared';
import { Icon, toast } from '@the-besir/ui';
import { api, writeClipboard } from '@the-besir/web/client';

/** 현장 일정 모아 보기 · 현장 일정 달력 · 체크리스트가 같이 쓰는 타입 · 도우미 · 작은 부품 */

export interface BUser {
  id: string;
  name: string;
  jobRole: string | null;
  orgRole: string;
}
export interface BVendor {
  id: string;
  name: string;
  trade: string;
  trades: string[];
  kind: string;
  contactName: string | null;
  phone: string | null;
  favorite: boolean;
}
export interface BProject {
  id: string;
  name: string;
  alias: string;
  colorKey: string | null;
  status: ProjectStatusKey;
  state: ProjectStateKey;
  startDate: string | null;
  endDate: string | null;
  completedOn: string | null;
  managerIds: string[];
  address: string;
  areaPyeong: number | null;
  siteInfo: string | null;
}
export interface BTask {
  id: string;
  projectId: string;
  sort: number;
  trade: string;
  name: string;
  startDate: string;
  endDate: string;
  done: boolean;
  vendor: string | null;
  vendorId: string | null;
  vendorIds: string[];
  userIds: string[];
  memo: string | null;
  startTime: string | null;
  confirmed: boolean;
  tentative: boolean;
  hideFromClient: boolean;
  by: string | null;
  byName: string | null;
  createdAt: string;
}
export interface BPay {
  id: string;
  projectId: string;
  label: string;
  amount: number;
  date: string;
  paid: number;
  state: 'PAID' | 'PARTIAL' | 'DUE';
}
export interface BOffice {
  id: string;
  title: string;
  date: string;
  endDate: string;
  time: string | null;
  tag: string | null;
  projectId: string | null;
  assigneeIds: string[];
  allStaff: boolean;
  isPrivate?: boolean;
}
export interface BoardOverview {
  from: string;
  to: string;
  today: string;
  projects: BProject[];
  tasks: BTask[];
  pays: BPay[];
  office: BOffice[];
}
export interface BoardMeta {
  me: string;
  today: string;
  company: { name: string };
  users: BUser[];
  vendors: BVendor[];
  trades: BoardTrade[];
  colors: BoardColors;
  copy: BoardCopy;
  notice: BoardNotice;
  prefs: BoardPrefs;
}

/* ───────── 한 번 받아 여러 부품이 같이 쓰는 설정 ───────── */

let cache: BoardMeta | null = null;
let pending: Promise<void> | null = null;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());

/** 직원 · 협력팀 · 공정 · 색 · 내 보기 설정. 한 화면에 여러 부품이 불러도 한 번만 받는다 */
export function useBoardMeta(quiet = false): BoardMeta | null {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    subs.add(force);
    if (!cache && !pending) {
      pending = api<BoardMeta>('board/meta')
        .then((m) => {
          cache = { ...m, prefs: { ...BOARD_PREFS_DEFAULT, ...m.prefs } };
          tell();
        })
        // quiet: 현장 일정 메뉴를 못 보는 사람이 다른 화면(사무실)에서 부를 때는 조용히 넘어간다
        .catch((e: Error) => {
          if (!quiet) toast(e.message);
        })
        .finally(() => {
          pending = null;
        });
    }
    return () => {
      subs.delete(force);
    };
  }, [quiet]);
  return cache;
}
export function patchMeta(p: Partial<BoardMeta>) {
  if (!cache) return;
  cache = { ...cache, ...p };
  tell();
}
let prefTimer: ReturnType<typeof setTimeout> | null = null;
let prefQueue: Partial<BoardPrefs> = {};
/** 내 보기 설정: 화면은 바로 바뀌고, 서버에는 조금 모아서 보낸다 */
export function savePrefs(p: Partial<BoardPrefs>) {
  if (!cache) return;
  patchMeta({ prefs: { ...cache.prefs, ...p } });
  prefQueue = { ...prefQueue, ...p };
  if (prefTimer) clearTimeout(prefTimer);
  prefTimer = setTimeout(() => {
    const data = prefQueue;
    prefQueue = {};
    prefTimer = null;
    api('board/prefs', { method: 'PUT', body: { data } }).catch((e: Error) => toast(e.message));
  }, 400);
}
/** 바꾸고 바로 창을 닫거나 다른 주소로 가도 저장되게, 모아 둔 설정을 떠나기 직전에 보낸다 */
function flushPrefs() {
  if (!prefTimer) return;
  clearTimeout(prefTimer);
  prefTimer = null;
  const data = prefQueue;
  prefQueue = {};
  void fetch('/api/board/prefs', { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data }) }).catch(() => undefined);
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', flushPrefs);

/* ───────── 날짜 ───────── */

export const WD = '일월화수목금토';
const ms = (v: string) => Date.parse(`${v.slice(0, 10)}T00:00:00Z`);
export const addDay = (v: string, n: number) => new Date(ms(v) + n * 86_400_000).toISOString().slice(0, 10);
export const dayDiff = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86_400_000);
export const dow = (v: string) => new Date(ms(v)).getUTCDay();
/** 그 날이 든 주의 첫날 (weekStart 0 일요일 · 1 월요일) */
export const weekOf = (v: string, weekStart: 0 | 1) => addDay(v, -((dow(v) - weekStart + 7) % 7));
export const md = (v: string) => `${Number(v.slice(5, 7))}/${Number(v.slice(8, 10))}`;
export const mdw = (v: string) => `${Number(v.slice(5, 7))}.${Number(v.slice(8, 10))} (${WD[dow(v)]})`;
export const kDate = (v: string) => `${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일 ${WD[dow(v)]}요일`;
export const monthStart = (v: string) => `${v.slice(0, 7)}-01`;
export const addMonth = (v: string, n: number) => {
  const d = new Date(ms(monthStart(v)));
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
export const monthEnd = (v: string) => addDay(addMonth(v, 1), -1);
export const todayStr = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const manwon = (n: number) => (n >= 10000 ? `${Math.round(n / 10000).toLocaleString('ko-KR')}만` : `${n.toLocaleString('ko-KR')}원`);

/* ───────── 찾기 (초성도 된다) ───────── */

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const cho = (s: string) =>
  [...s]
    .map((c) => {
      const k = c.charCodeAt(0) - 0xac00;
      return k >= 0 && k <= 11171 ? CHO[Math.floor(k / 588)] : c;
    })
    .join('');
export function hit(q: string, text: string) {
  const a = q.replace(/\s+/g, '').toLowerCase();
  if (!a) return true;
  const b = text.replace(/\s+/g, '').toLowerCase();
  return b.includes(a) || cho(b).includes(a);
}

/* ───────── 색 ───────── */

export interface Swatch {
  bg: string;
  fg: string;
  line: string;
}
export const projectSwatch = (p: { id: string; colorKey?: string | null }, c: BoardColors): Swatch => boardSwatch(projectColorIdx(p), c);
export const tradeSwatch = (trade: string, m: Pick<BoardMeta, 'trades' | 'colors'>): Swatch => boardSwatch(tradeColorIdx(trade, m.trades, m.colors), axisTone(m.colors, 'trade'));
export const userSwatch = (userId: string, c: BoardColors): Swatch => boardSwatch(userColorIdx(userId, c), axisTone(c, 'team'));
/** A/S 방문으로 잡힌 팀 일정인지 */
export const isAsVisit = (e: { tag?: string | null; title: string }) => e.tag === 'A/S' || e.title.startsWith('[A/S]');
/** 팀 일정 · A/S 방문 · 수금 색 */
export const teamSwatch = (k: 'office' | 'pay' | 'as', c: BoardColors): Swatch => boardSwatch(c[k], axisTone(c, 'team'));
export const officeSwatch = (e: { tag?: string | null; title: string }, c: BoardColors): Swatch => teamSwatch(isAsVisit(e) ? 'as' : 'office', c);
/** 내가 끌어 정한 현장 순서. 순서에 없는 현장은 받은 순서대로 뒤에 */
export function orderProjects<T extends { id: string }>(list: T[], order: string[]): T[] {
  if (!order.length) return list;
  const at = new Map(order.map((id, i) => [id, i]));
  return [...list].sort((a, b) => (at.get(a.id) ?? 9999) - (at.get(b.id) ?? 9999));
}
/** 모아 보기 막대 색: 현장색 또는 (첫) 담당자색 */
export function barSwatch(p: BProject, m: BoardMeta): Swatch {
  if (m.prefs.colorBy === 'owner' && p.managerIds[0]) return userSwatch(p.managerIds[0], m.colors);
  return projectSwatch(p, m.colors);
}
/** 현장 상태에 따른 막대 모양: 채움 · 테두리 · 회색 */
export function barKind(p: BProject, c: BoardColors): 'fill' | 'line' | 'gray' {
  if (p.state === 'COMPLETED' || p.state === 'HALTED' || p.state === 'ON_HOLD') return 'gray';
  if (p.state === 'QUOTING') return c.quoting === 'LINE' ? 'line' : 'fill';
  if (p.state === 'PLANNED') return c.planned === 'LINE' ? 'line' : 'fill';
  return 'fill';
}

/* ───────── 주 단위 달력에 막대 놓기 ───────── */

export interface Seg<T> {
  key: string;
  /** 줄을 맞출 묶음 (현장 id). 같은 묶음은 한 주 안에서 이어진 줄을 쓴다 */
  group: string;
  from: string;
  to: string;
  data: T;
}
export interface Placed<T> extends Seg<T> {
  c0: number;
  c1: number;
  lane: number;
  /** 앞 · 뒤 주로 이어진다 */
  openL: boolean;
  openR: boolean;
}
/** 한 주(ws 부터 7일) 안에 걸치는 막대를 칸 · 줄에 놓는다. align 이면 같은 묶음끼리 줄을 모은다 */
export function placeWeek<T>(segs: Seg<T>[], ws: string, align: boolean): { bars: Placed<T>[]; lanes: number } {
  const we = addDay(ws, 6);
  const inWeek = segs
    .filter((s) => s.from <= we && s.to >= ws)
    .map((s) => ({
      ...s,
      c0: Math.max(0, dayDiff(ws, s.from)),
      c1: Math.min(6, dayDiff(ws, s.to)),
      openL: s.from < ws,
      openR: s.to > we,
      lane: 0,
    }));
  const fit = (rows: boolean[][], b: { c0: number; c1: number }, base: number) => {
    for (let r = base; ; r++) {
      rows[r] ??= Array<boolean>(7).fill(false);
      if (rows[r]!.slice(b.c0, b.c1 + 1).every((x) => !x)) {
        for (let c = b.c0; c <= b.c1; c++) rows[r]![c] = true;
        return r;
      }
    }
  };
  const rows: boolean[][] = [];
  if (!align) {
    inWeek.sort((a, b) => a.c0 - b.c0 || b.c1 - a.c1);
    for (const b of inWeek) b.lane = fit(rows, b, 0);
    return { bars: inWeek, lanes: rows.length };
  }
  const groups: string[] = [];
  for (const b of inWeek) if (!groups.includes(b.group)) groups.push(b.group);
  let base = 0;
  for (const g of groups) {
    const mine = inWeek.filter((b) => b.group === g).sort((a, b) => a.c0 - b.c0 || b.c1 - a.c1);
    const sub: boolean[][] = [];
    for (const b of mine) b.lane = base + fit(sub, b, 0);
    base += sub.length;
  }
  return { bars: inWeek, lanes: base };
}

/** 이어지는 같은 공정(같은 현장 · 같은 글 · 날짜가 붙어 있음)을 막대 하나로 묶는다. join 이 꺼져 있으면 하루씩 나눈다 */
export function toSegs(tasks: BTask[], join: boolean): Seg<BTask[]>[] {
  if (!join) {
    return tasks.flatMap((t) =>
      Array.from({ length: dayDiff(t.startDate, t.endDate) + 1 }, (_, i) => {
        const d = addDay(t.startDate, i);
        return { key: `${t.id}:${d}`, group: t.projectId, from: d, to: d, data: [t] };
      }),
    );
  }
  const out: Seg<BTask[]>[] = [];
  const sorted = [...tasks].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const same = (a: BTask, b: BTask) =>
    a.projectId === b.projectId && a.name === b.name && a.trade === b.trade && (a.startTime ?? '') === (b.startTime ?? '') && a.confirmed === b.confirmed && a.tentative === b.tentative;
  for (const t of sorted) {
    const prev = out.find((s) => same(s.data[0]!, t) && addDay(s.to, 1) === t.startDate);
    if (prev) {
      prev.to = t.endDate;
      prev.data.push(t);
    } else out.push({ key: t.id, group: t.projectId, from: t.startDate, to: t.endDate, data: [t] });
  }
  return out;
}

/* ───────── 작은 부품 ───────── */

/** 창. 안에서 글을 적다가 바깥을 누르면 콘솔의 UnsavedGuard 가 먼저 묻는다 */
export function BoardModal({
  title,
  onClose,
  children,
  foot,
  wide,
  width,
  head,
  cls,
  float,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** 아래 붙는 버튼 줄 */
  foot?: ReactNode;
  wide?: boolean;
  width?: number;
  /** 제목 오른쪽 */
  head?: ReactNode;
  cls?: string;
  /** 뒤 화면을 보며 쓰는 창: 뒤판이 옅고 제목 줄을 끌어 옮긴다 */
  float?: boolean;
}) {
  const [at, setAt] = useState({ x: 0, y: 0 });
  const close = useRef(onClose);
  close.current = onClose;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 맨 위 창만 닫는다
      const tops = [...document.querySelectorAll('.modal.show .box')];
      if (tops[tops.length - 1] === box.current) close.current();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  return (
    <div className={`modal show lk-bd-modal ${float ? 'lk-float' : ''} ${cls ?? ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`box col ${wide ? 'wide' : ''}`} style={{ ...(width ? { maxWidth: width } : {}), ...(float ? { transform: `translate(${at.x}px, ${at.y}px)` } : {}) }} role="dialog" aria-modal="true">
        <div
          className="row"
          onPointerDown={
            float
              ? (e) => {
                  if ((e.target as Element).closest('button')) return;
                  const from = { x: e.clientX - at.x, y: e.clientY - at.y };
                  const move = (m: PointerEvent) => setAt({ x: m.clientX - from.x, y: Math.max(m.clientY - from.y, -window.innerHeight / 2) });
                  const up = () => {
                    window.removeEventListener('pointermove', move);
                    window.removeEventListener('pointerup', up);
                  };
                  window.addEventListener('pointermove', move);
                  window.addEventListener('pointerup', up);
                }
              : undefined
          }
        >
          <h2>{title}</h2>
          <span className="grow" />
          {head}
          <button className="btn sm ghost lk-bd-x" onClick={onClose} aria-label="닫기">
            <Icon name="x" size={20} />
          </button>
        </div>
        {children}
        {foot && <div className="row lk-bd-foot">{foot}</div>}
      </div>
    </div>
  );
}

/** 바깥을 누르면 닫히는 작은 판 (필터 · 메뉴) */
export function useOutside(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) cb.current();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && cb.current();
    const t = setTimeout(() => window.addEventListener('mousedown', down), 0);
    window.addEventListener('keydown', esc);
    return () => {
      clearTimeout(t);
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  return ref;
}

/** 켜고 끄기 한 줄 */
export function Check({ on, onChange, children, sub }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; sub?: ReactNode }) {
  return (
    <label className="lk-bd-check">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {children}
        {sub && <small>{sub}</small>}
      </span>
    </label>
  );
}

/** 둘 · 셋 중 하나 고르기 */
export function Seg2<T extends string | number>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={String(k)} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** 직원 여러 명 고르기 */
export function PeoplePicker({
  users,
  value,
  onClose,
  onDone,
  title = '담당자 선택',
  max = 50,
}: {
  users: BUser[];
  value: string[];
  onClose: () => void;
  onDone: (ids: string[]) => void;
  title?: string;
  max?: number;
}) {
  const [sel, setSel] = useState<string[]>(value);
  const [q, setQ] = useState('');
  const list = users.filter((u) => hit(q, u.name));
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < max ? [...s, id] : s));
  return (
    <BoardModal
      title={title}
      onClose={onClose}
      width={420}
      foot={
        <>
          <button className="btn ghost" onClick={() => setSel([])}>
            모두 해제
          </button>
          <span className="grow xs mut">
            {sel.length} / {max}
          </span>
          <button className="btn acc" onClick={() => onDone(sel)}>
            완료
          </button>
        </>
      }
    >
      <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 초성으로 찾기" autoFocus />
      <div className="lk-bd-picks">
        {list.length === 0 && <p className="sm mut">찾는 사람이 없어요.</p>}
        {list.map((u) => (
          <button key={u.id} type="button" className={sel.includes(u.id) ? 'on' : ''} onClick={() => toggle(u.id)} aria-pressed={sel.includes(u.id)}>
            <i className="lk-bd-face">{u.name.slice(0, 1)}</i>
            <span className="grow">
              <b>{u.name}</b>
              {u.jobRole && <small>{u.jobRole}</small>}
            </span>
            {sel.includes(u.id) && <Icon name="check" size={18} />}
          </button>
        ))}
      </div>
    </BoardModal>
  );
}

/** 공정 고르기: 이 현장 공정 먼저, 이어서 전체(시공 순). 없으면 적어서 쓴다 */
export function TradePicker({
  trades,
  siteTrades,
  value,
  onClose,
  onPick,
  onManage,
}: {
  trades: BoardTrade[];
  /** 이 현장 일정 · 견적에 있는 공정 */
  siteTrades?: string[];
  value: string | null;
  onClose: () => void;
  onPick: (trade: string | null) => void;
  onManage?: () => void;
}) {
  const [q, setQ] = useState('');
  const on = trades.filter((t) => !t.off);
  const site = useMemo(() => (siteTrades ?? []).filter((n, i, a) => a.indexOf(n) === i && hit(q, n)), [siteTrades, q]);
  const all = on.filter((t) => hit(q, t.name) || (t.words ?? []).some((w) => hit(q, w)));
  const typed = q.trim();
  const fresh = typed && !on.some((t) => t.name === typed);
  const Item = ({ name, hint }: { name: string; hint?: string }) => (
    <button type="button" className={value === name ? 'on' : ''} onClick={() => onPick(name)}>
      <span className="grow">
        <b>{name}</b>
        {hint && <small>{hint}</small>}
      </span>
      {value === name && <Icon name="check" size={18} />}
    </button>
  );
  return (
    <BoardModal
      title="공정 선택"
      onClose={onClose}
      width={420}
      foot={
        <>
          {onManage && (
            <button className="btn ghost" onClick={onManage}>
              공정 관리
            </button>
          )}
          <span className="grow" />
          <button className="btn" onClick={() => onPick(null)}>
            공정 지정 안 함
          </button>
        </>
      }
    >
      <input data-guard-skip value={q} onChange={(e) => setQ(e.target.value)} placeholder="공정 이름 · 초성으로 찾기" autoFocus />
      <div className="lk-bd-picks">
        {fresh && (
          <button type="button" onClick={() => onPick(typed)}>
            <Icon name="plus" size={18} />
            <span className="grow">
              <b>“{typed}” 그대로 쓰기</b>
            </span>
          </button>
        )}
        {site.length > 0 && <h4>이 현장 공정</h4>}
        {site.map((n) => (
          <Item key={`s${n}`} name={n} />
        ))}
        <h4>전체 공정 · 시공 순</h4>
        {all.length === 0 && <p className="sm mut">목록에 없으면 찾는 칸에 적어서 더해요.</p>}
        {all.map((t) => (
          <Item key={t.name} name={t.name} hint={t.hint} />
        ))}
      </div>
    </BoardModal>
  );
}

/** 글을 복사판에 넣는다 */
export async function copyText(text: string, ok = '복사했어요.') {
  try {
    await writeClipboard(text);
    toast(ok);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const done = document.execCommand('copy');
    ta.remove();
    toast(done ? ok : '복사하지 못했어요. 글을 직접 골라 복사해 주세요.');
  }
}

/** 화면 폭이 휴대폰인지 */
export function useNarrow(max = 860) {
  const [n, setN] = useState(false);
  useEffect(() => {
    const q = window.matchMedia(`(max-width: ${max}px)`);
    const f = () => setN(q.matches);
    f();
    q.addEventListener('change', f);
    return () => q.removeEventListener('change', f);
  }, [max]);
  return n;
}
