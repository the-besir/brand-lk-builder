'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { PAY_TYPES, SPEND_KIND_LABEL, SPEND_VAT_SHORT, projectColor, projectState, type ExpenseStatusKey, type ProjectStatusKey, type SpendVatKey } from '@the-besir/shared';
import { Icon, toast, type IconName } from '@the-besir/ui';
import { api, writeClipboard } from '@the-besir/web/client';
import { full, num } from './interior';
import { DateInput } from './date-field';

/* ───────── 서버가 주는 모양 ───────── */
export interface SpendFile {
  id: string;
  kind: string;
  fileId: string;
  name: string;
  mime: string;
  url: string | null;
}
export interface SpendLineV {
  ref: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  cost: number | null;
}
export interface SpendWorkerV {
  name: string;
  account: string | null;
  days: number;
  rate: number;
  meal: number;
  fare: number;
}
export interface SpendRow {
  id: string;
  projectId: string | null;
  project: { id: string; name: string; status: ProjectStatusKey; colorKey: string | null } | null;
  company: boolean;
  date: string;
  usedOn: string | null;
  trade: string;
  auto: boolean;
  kind: string;
  vendorId: string | null;
  vendor: { id: string; name: string; kind: string } | null;
  payeeName: string | null;
  payee: string;
  item: string;
  memo: string | null;
  amount: number | null;
  signed: number | null;
  refund: boolean;
  points: number | null;
  vatType: string | null;
  method: string | null;
  cardAlias: string | null;
  isPrivate: boolean;
  invoiceOn: boolean;
  evidence: string | null;
  status: ExpenseStatusKey;
  paid: boolean;
  paidAt: string | null;
  due: string | null;
  payDue: string | null;
  deduct: 'tax33' | 'employ09' | null;
  bear: boolean;
  tax: number | null;
  net: number | null;
  workers: SpendWorkerV[];
  account: string | null;
  splitGroup: string | null;
  splitLabel: string | null;
  recurringId: string | null;
  src: string | null;
  requestedBy: string | null;
  requestedByName: string | null;
  lines: SpendLineV[];
  isOrder: boolean;
  receipt: unknown;
  receiptIssue: boolean;
  finish: { id: string; name: string; space: string } | null;
  files: SpendFile[];
  createdAt: string;
}
export interface SpendList {
  rows: SpendRow[];
  total: number;
  offset: number;
  limit: number;
  sum: number;
  byKind: Record<string, number>;
  waitSum: number;
  waitCount: number;
  autoCount: number;
  invoiceMissing: number;
  issueCount: number;
  orderCount: number;
}
export interface BootProject {
  id: string;
  name: string;
  status: ProjectStatusKey;
  colorKey: string | null;
  trades: string[];
}
export interface BootVendor {
  id: string;
  name: string;
  kind: string;
  trade: string;
  trades: string[];
  unitPrice: string | null;
  payType: string | null;
  account: string | null;
  payMethod: string;
  taxOnUs: boolean;
  unit: string;
}
export interface BootCard {
  id: string;
  label: string;
  active: boolean;
  isDefault: boolean;
  count: number;
}
export interface Boot {
  today: string;
  opts: { paySchedule: boolean; invoice: boolean };
  cards: BootCard[];
  trades: string[];
  customTrades: string[];
  memory: Record<string, { trade: string; kind: string }>;
  projects: BootProject[];
  vendors: BootVendor[];
  canSeeCost: boolean;
  canWrite: boolean;
  /** 현장 지출만이라도 적을 수 있는가 */
  canAdd: boolean;
  canAddProject: boolean;
}

export function useBoot() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const reload = useCallback(() => {
    api<Boot>('spend/boot')
      .then(setBoot)
      .catch((e: Error) => toast(e.message));
  }, []);
  useEffect(reload, [reload]);
  return { boot, setBoot, reload };
}

/* ───────── 글자 · 날짜 ───────── */
export const W = (n: number | null | undefined) => (n == null ? '–' : `${full(n)}원`);
/** 큰 숫자를 만 원으로 줄여 읽기 쉽게 */
export function man(n: number | null | undefined) {
  if (n == null) return '–';
  const a = Math.abs(n);
  const s = n < 0 ? '−' : '';
  if (a >= 100_000_000) return `${s}${(a / 100_000_000).toFixed(a % 100_000_000 === 0 ? 0 : 1)}억`;
  if (a >= 10_000) return `${s}${Math.round(a / 10_000).toLocaleString('ko-KR')}만`;
  return `${s}${a.toLocaleString('ko-KR')}`;
}
export const signedW = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${full(Math.abs(n))}원`;
const WD = ['일', '월', '화', '수', '목', '금', '토'];
export const mdw = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`;
};
export const md = (iso: string | null | undefined) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '');
export const ymd = (iso: string | null | undefined) => (iso ? iso.slice(2, 10) : '');
export const kindLabel = (k: string) => SPEND_KIND_LABEL[k] ?? k;
/** 지급 형태의 한글 이름. 저장값(FREELANCE 등)을 화면에 그대로 내보내지 않는다 */
export const payTypeLabel = (k: string | null | undefined) => {
  if (!k) return '';
  const p = k in PAY_TYPES ? PAY_TYPES[k as keyof typeof PAY_TYPES] : null;
  return p ? `${p.label} · ${p.sub}` : k;
};
export const vatLabel = (v: string | null) => SPEND_VAT_SHORT[(v ?? '포함') as SpendVatKey] ?? 'VAT 포함';
export const methodLabel = (r: { method: string | null; cardAlias: string | null }) => r.cardAlias ?? r.method ?? '';
export const isDone = (s: ProjectStatusKey) => projectState(s) === 'COMPLETED';
export const siteName = (r: Pick<SpendRow, 'project'>) => r.project?.name ?? '사무실';
export const amountOf = (v: string) => num(v) ?? 0;

/* ───────── 기간 ───────── */
export type Period = { mode: 'all' | 'this' | 'month' | 'range'; ym: string; from: string; to: string };
const pad = (n: number) => String(n).padStart(2, '0');
export const monthEnd = (ym: string) => `${ym}-${pad(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate())}`;
export const periodInit = (today: string): Period => ({ mode: 'all', ym: today.slice(0, 7), from: `${today.slice(0, 7)}-01`, to: today });
export function periodRange(p: Period, today: string): { from?: string; to?: string } {
  if (p.mode === 'this') return { from: `${today.slice(0, 7)}-01`, to: monthEnd(today.slice(0, 7)) };
  if (p.mode === 'month') return { from: `${p.ym}-01`, to: monthEnd(p.ym) };
  if (p.mode === 'range') return { from: p.from || undefined, to: p.to || undefined };
  return {};
}
export const periodLabel = (p: Period, today: string) =>
  p.mode === 'all' ? '전체 기간' : p.mode === 'this' ? `${Number(today.slice(5, 7))}월` : p.mode === 'month' ? `${p.ym.slice(0, 4)}년 ${Number(p.ym.slice(5, 7))}월` : `${p.from || '처음'} ~ ${p.to || '오늘'}`;

/** 전체 · 이번 달 · 월별(년도 + 열두 달) · 기간(시작 ~ 끝) */
export function PeriodPick({ value, onChange, today }: { value: Period; onChange: (p: Period) => void; today: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false), open);
  const y = Number(value.ym.slice(0, 4));
  return (
    <div className="lk-sp-period" ref={ref}>
      <div className="seg" role="group" aria-label="기간">
        {(
          [
            ['all', '전체'],
            ['this', '이번 달'],
            ['month', value.mode === 'month' ? `${y}년 ${Number(value.ym.slice(5, 7))}월` : '월별'],
            ['range', '기간'],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            className={value.mode === k ? 'on' : ''}
            onClick={() => {
              onChange({ ...value, mode: k });
              setOpen(k === 'month');
            }}
          >
            {l}
          </button>
        ))}
      </div>
      {value.mode === 'month' && open && (
        <div className="lk-sp-pop lk-sp-months" data-guard-skip>
          <div className="row">
            <button className="btn sm ghost" aria-label="이전 해" onClick={() => onChange({ ...value, ym: `${y - 1}${value.ym.slice(4)}` })}>
              <Icon name="chevL" size={16} />
            </button>
            <b className="grow" style={{ textAlign: 'center' }}>
              {y}년
            </b>
            <button className="btn sm ghost" aria-label="다음 해" onClick={() => onChange({ ...value, ym: `${y + 1}${value.ym.slice(4)}` })}>
              <Icon name="chevR" size={16} />
            </button>
          </div>
          <div className="grid">
            {Array.from({ length: 12 }, (_, i) => (
              <button
                key={i}
                className={`chip ${value.ym === `${y}-${pad(i + 1)}` ? 'on' : ''}`}
                onClick={() => {
                  onChange({ ...value, ym: `${y}-${pad(i + 1)}` });
                  setOpen(false);
                }}
              >
                {i + 1}월
              </button>
            ))}
          </div>
        </div>
      )}
      {value.mode === 'range' && (
        <div className="lk-sp-range" data-guard-skip>
          <DateInput aria-label="시작일" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          <span className="mut">~</span>
          <DateInput aria-label="종료일" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </div>
      )}
    </div>
  );
}

/** 정산 · 손익보고의 기간: 단위(전체 · 월별 · 분기 · 연간) + ◀ ▶ */
export type Span = { unit: 'all' | 'month' | 'quarter' | 'year'; ym: string };
export function spanRange(s: Span): { from?: string; to?: string } {
  const y = Number(s.ym.slice(0, 4));
  const m = Number(s.ym.slice(5, 7));
  if (s.unit === 'month') return { from: `${s.ym}-01`, to: monthEnd(s.ym) };
  if (s.unit === 'quarter') {
    const q = Math.floor((m - 1) / 3);
    return { from: `${y}-${pad(q * 3 + 1)}-01`, to: monthEnd(`${y}-${pad(q * 3 + 3)}`) };
  }
  if (s.unit === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  return {};
}
export function spanLabel(s: Span) {
  const y = Number(s.ym.slice(0, 4));
  const m = Number(s.ym.slice(5, 7));
  return s.unit === 'all' ? '전체 기간' : s.unit === 'month' ? `${y}년 ${m}월` : s.unit === 'quarter' ? `${y}년 ${Math.floor((m - 1) / 3) + 1}분기` : `${y}년`;
}
export function SpanPick({ value, onChange }: { value: Span; onChange: (s: Span) => void }) {
  const move = (dir: number) => {
    const y = Number(value.ym.slice(0, 4));
    const m = Number(value.ym.slice(5, 7));
    const step = value.unit === 'year' ? 12 : value.unit === 'quarter' ? 3 : 1;
    const t = y * 12 + (m - 1) + dir * step;
    onChange({ ...value, ym: `${Math.floor(t / 12)}-${pad((t % 12) + 1)}` });
  };
  return (
    <div className="lk-sp-span">
      <div className="seg" role="group" aria-label="단위">
        {(
          [
            ['all', '전체'],
            ['month', '월별'],
            ['quarter', '분기'],
            ['year', '연간'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={value.unit === k ? 'on' : ''} onClick={() => onChange({ ...value, unit: k })}>
            {l}
          </button>
        ))}
      </div>
      {value.unit !== 'all' && (
        <div className="lk-sp-step">
          <button className="btn sm ghost" aria-label="이전" onClick={() => move(-1)}>
            <Icon name="chevL" size={16} />
          </button>
          <b>{spanLabel(value)}</b>
          <button className="btn sm ghost" aria-label="다음" onClick={() => move(1)}>
            <Icon name="chevR" size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

/* ───────── 작은 부품 ───────── */
export function useOutside(ref: React.RefObject<HTMLElement | null>, close: () => void, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const f = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('mousedown', f);
    window.addEventListener('keydown', k);
    return () => {
      window.removeEventListener('mousedown', f);
      window.removeEventListener('keydown', k);
    };
  }, [ref, close, on]);
}

export function usePhone() {
  const [p, setP] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 860px)');
    const f = () => setP(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  return p;
}

/** 창. 머리 줄 · 본문 · 아래 버튼 줄. 적은 것이 있으면 바깥을 눌러도 바로 닫히지 않는다(UnsavedGuard) */
export function Dlg({ title, sub, wide, onClose, children, foot }: { title: ReactNode; sub?: ReactNode; wide?: boolean; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // 맨 위 창만 닫는다
      const tops = document.querySelectorAll('.modal.show');
      if (tops[tops.length - 1] === box.current?.parentElement && !document.querySelector('.tb-dp')) onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal show" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`box col lk-sp-dlg ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <div className="grow">
            <h2>{title}</h2>
            {sub && <p className="sm mut">{sub}</p>}
          </div>
          <button className="btn sm ghost lk-sp-x" onClick={onClose}>
            <Icon name="x" size={18} />
            <span>닫기</span>
          </button>
        </div>
        {children}
        {foot && <div className="row">{foot}</div>}
      </div>
    </div>
  );
}

/** 금액 칸: 쉼표를 넣어 보여 준다 */
export function MoneyInput({ value, onChange, placeholder = '0', ariaLabel, calc, disabled, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel?: string; calc?: boolean; disabled?: boolean; autoFocus?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="lk-sp-money">
      <input value={value} inputMode="numeric" disabled={disabled} autoFocus={autoFocus} aria-label={ariaLabel} placeholder={placeholder} onChange={(e) => onChange(full(num(e.target.value)))} />
      {calc && !disabled && (
        <button type="button" className="lk-sp-calcbtn" aria-label="금액 계산기" title="금액 계산기" onClick={() => setOpen((x) => !x)}>
          <Icon name="spCalc" size={18} />
        </button>
      )}
      {open && (
        <Calc
          start={value}
          onClose={() => setOpen(false)}
          onUse={(v) => {
            onChange(full(v));
            setOpen(false);
          }}
        />
      )}
    </span>
  );
}

/** 금액 계산기: 사칙연산, 원 단위 반올림 */
export function Calc({ start, onUse, onClose }: { start: string; onUse: (v: number) => void; onClose: () => void }) {
  const [exp, setExp] = useState(() => String(num(start) ?? ''));
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, onClose, true);
  const value = (() => {
    const s = exp.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    if (!/^[\d+\-*/().\s]+$/.test(s)) return null;
    try {
      const tokens = s.match(/\d+\.?\d*|[+\-*/()]/g) ?? [];
      let i = 0;
      const prim = (): number => {
        const t = tokens[i++];
        if (t === '(') {
          const v = sumf();
          i++;
          return v;
        }
        if (t === '-') return -prim();
        return Number(t);
      };
      const mul = (): number => {
        let v = prim();
        while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * prim() : v / prim();
        return v;
      };
      const sumf = (): number => {
        let v = mul();
        while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + mul() : v - mul();
        return v;
      };
      const v = sumf();
      return Number.isFinite(v) ? Math.round(v) : null;
    } catch {
      return null;
    }
  })();
  const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '000', '.', '+'];
  return (
    <div className="lk-sp-pop lk-sp-calc" ref={ref} data-guard-skip>
      <input
        value={exp}
        aria-label="계산식"
        autoFocus
        placeholder="예: 120000 × 3 + 55000"
        onChange={(e) => setExp(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && value != null) onUse(Math.max(0, value));
        }}
      />
      <div className="keys">
        {keys.map((k) => (
          <button key={k} type="button" onClick={() => setExp((x) => x + k)}>
            {k}
          </button>
        ))}
        <button type="button" onClick={() => setExp('')}>
          지움
        </button>
        <button type="button" onClick={() => setExp((x) => x.slice(0, -1))}>
          ←
        </button>
        <button type="button" onClick={() => setExp((x) => x + '(')}>
          (
        </button>
        <button type="button" onClick={() => setExp((x) => x + ')')}>
          )
        </button>
      </div>
      <div className="row sp">
        <span className="sm mut">넣을 금액 · 원 단위 반올림</span>
        <b>{value == null ? '–' : W(value)}</b>
      </div>
      <button type="button" className="btn on" disabled={value == null || value < 0} onClick={() => value != null && onUse(value)}>
        이 금액 넣기
      </button>
    </div>
  );
}

/** 현장 이름 앞의 색 점 */
export function SiteDot({ p }: { p: { id: string; colorKey?: string | null } | null }) {
  if (!p) return <i className="lk-sp-dot office" />;
  const c = projectColor(p);
  return <i className="lk-sp-dot" style={{ background: c.fg }} />;
}

export function KindTag({ kind }: { kind: string }) {
  return <span className={`lk-sp-kind k-${kind}`}>{kindLabel(kind)}</span>;
}

/** 결제 상태. 보기만 하는 표시이고, 바꾸는 것은 PayButton 이 한다 */
export function PayTag({ paid }: { paid: boolean }) {
  return <span className={`tag ${paid ? 'grn' : 'yel'}`}>{paid ? '결제 완료' : '결제 대기'}</span>;
}

/** 대기면 [결제 확인], 완료면 [되돌리기]. 지금 상태가 아니라 누르면 일어날 일을 적는다 */
export function PayButton({ paid, onToggle, disabled }: { paid: boolean; onToggle: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className={`btn sm ${paid ? 'ghost' : ''}`}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        // 두 번 눌러 바로 되돌려지지 않게
        if (e.detail < 2) onToggle();
      }}
    >
      {paid ? '되돌리기' : '결제 확인'}
    </button>
  );
}

export function Check({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className="lk-sp-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function IconBtn({ icon, label, onClick, on, className = '' }: { icon: IconName; label: string; onClick: (e: React.MouseEvent) => void; on?: boolean; className?: string }) {
  return (
    <button type="button" className={`btn sm ${on ? 'on' : ''} ${className}`} onClick={onClick}>
      <Icon name={icon} size={16} />
      {label}
    </button>
  );
}

/** 숫자 요약 한 칸 (옅은 면) */
export function Stat({ label, value, sub, tone, onClick, on }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'red' | 'grn' | 'dark'; onClick?: () => void; on?: boolean }) {
  const C = onClick ? 'button' : 'div';
  return (
    <C className={`lk-sp-stat ${tone ?? ''} ${on ? 'on' : ''}`} onClick={onClick} {...(onClick ? { type: 'button' as const, 'aria-pressed': !!on } : {})}>
      <span className="l">{label}</span>
      <b className="v">{value}</b>
      {sub && <span className="s">{sub}</span>}
    </C>
  );
}

/** 얼마나 찼는지 보여 주는 막대 (100% 를 넘으면 빨강) */
export function Meter({ pct, label }: { pct: number | null; label?: string }) {
  const v = pct ?? 0;
  return (
    <span className={`lk-sp-meter ${v > 100 ? 'over' : ''}`} role="img" aria-label={label ?? `${v}%`}>
      <i style={{ width: `${Math.min(100, Math.max(0, v))}%` }} />
    </span>
  );
}

export async function copyText(text: string, msg = '복사했어요.') {
  try {
    await writeClipboard(text);
    toast(msg);
  } catch {
    toast('복사하지 못했어요. 길게 눌러 직접 복사해 주세요.');
  }
}

export interface PrintSection {
  heading: string;
  note?: string;
  head: string[];
  /** 오른쪽으로 붙일 열 번호 */
  right?: number[];
  rows: (string | number)[][];
  foot?: (string | number)[];
}
export interface PrintDoc {
  title: string;
  sub?: string;
  totals?: { label: string; value: string }[];
  sections: PrintSection[];
  note?: string;
}
/** 인쇄 화면(/print/spend)에 넘길 내용을 잠깐 담아 두고 새 창을 연다 */
export function openPrint(doc: PrintDoc) {
  const key = `spend-print-${Date.now()}`;
  try {
    localStorage.setItem(key, JSON.stringify(doc));
  } catch {
    return toast('인쇄할 내용이 너무 많아요. 기간을 줄여 주세요.');
  }
  window.open(`/print/spend?k=${key}`, '_blank');
}

export const FILE_MAX = 15 * 1024 * 1024;
export function pickFiles(list: FileList | File[] | null | undefined) {
  const ok: File[] = [];
  for (const f of [...(list ?? [])]) {
    if (!(f.type.startsWith('image/') || f.type === 'application/pdf')) toast('사진이나 PDF 만 올릴 수 있어요.');
    else if (f.size > FILE_MAX) toast(`${f.name} 은 15MB 를 넘어요.`);
    else ok.push(f);
  }
  return ok;
}

/** 보여 줄 지급 예정일. 서버는 정한 날도 거래처 결제 조건도 없으면 쓴 날을 그대로 채워 보내므로 그때는 비운다 */
export const dueOf = (r: { paid: boolean; due: string | null; payDue: string | null; date: string }) => {
  if (r.paid) return null;
  if (r.payDue) return r.payDue.slice(0, 10);
  const due = r.due?.slice(0, 10);
  return due && due !== r.date.slice(0, 10) ? due : null;
};
