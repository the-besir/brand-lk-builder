'use client';

/**
 * 더비서 템플릿(tb) 공용 부품. 색 · 글자 · 여백은 styles/tb-tokens.css 의 뜻 이름만 쓴다.
 * 모양은 styles/tb.css. 본사 콘솔 · 점주 포털이 같이 쓴다.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../components/icon';

/* ---------- 페이지 탭: 밑줄. 전역 메뉴(면) · 필터(테두리 상자)와 모양이 다르다 ---------- */
export function TbTabs<K extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly (readonly [K, string])[];
  value: K;
  onChange: (k: K) => void;
  label: string;
}) {
  return (
    <div className="tb-tabs" role="tablist" aria-label={label}>
      {items.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={k === value} className="tb-tab" onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/* ---------- 두세 칸 전환: 회색 길 위에 고른 칸만 흰 면 (.tb-seg) ----------
 * 길 모서리 12 = 칸 모서리 8 + 안쪽 4. full: 폼 칸처럼 너비를 다 쓰고 칸을 똑같이 나눈다 (2026-12-19 컴포넌트로 묶음) */
export function TbSeg<K extends string>({
  items,
  value,
  onChange,
  label,
  full,
}: {
  items: readonly (readonly [K, string])[];
  value: K;
  onChange: (k: K) => void;
  label: string;
  full?: boolean;
}) {
  return (
    <div className={`tb-seg ${full ? 'is-full' : ''}`} role="group" aria-label={label}>
      {items.map(([k, l]) => (
        <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/* ---------- 기간 넘기기: ‹ 2026년 › ---------- */
export function TbStepper({
  children,
  onPrev,
  onNext,
  prev,
  next,
  nextOff,
}: {
  children: ReactNode;
  onPrev: () => void;
  onNext: () => void;
  /** 버튼 설명 (화면 읽기 프로그램용) */
  prev: string;
  next: string;
  nextOff?: boolean;
}) {
  return (
    <div className="tb-step">
      <button type="button" aria-label={prev} onClick={onPrev}>
        <Icon name="chevL" size={16} />
      </button>
      <span className="tb-step-v" aria-live="polite">{children}</span>
      <button type="button" aria-label={next} onClick={onNext} disabled={nextOff}>
        <Icon name="chevR" size={16} />
      </button>
    </div>
  );
}

/* ---------- 선택 상자: 선택지가 일곱 개를 넘으면 칩 줄 대신 이것 ---------- */
export interface TbOption {
  value: string;
  label: string;
  /** 오른쪽에 붙는 짧은 보조 글자 (예: 직영) */
  hint?: string;
}
export function TbSelect({
  label,
  value,
  options,
  onChange,
  searchable,
}: {
  /** 무엇을 고르는지 (예: 매장). 상자 안 앞머리에 작게 보인다 */
  label: string;
  value: string;
  options: TbOption[];
  onChange: (v: string) => void;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const cur = options.find((o) => o.value === value) ?? options[0];
  const shown = useMemo(() => {
    const k = q.trim();
    return k ? options.filter((o) => o.label.includes(k)) : options;
  }, [options, q]);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setAt(Math.max(0, options.findIndex((o) => o.value === value)));
    const t = setTimeout(() => input.current?.focus(), 0);
    const out = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', out);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', out);
    };
    // 열릴 때 한 번만 맞춘다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAt((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setAt((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && shown[at]) {
      e.preventDefault();
      pick(shown[at].value);
    }
  };

  return (
    <div className="tb-sel" ref={root} onKeyDown={open ? onKey : undefined}>
      <button type="button" className="tb-sel-btn" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((v) => !v)}>
        <span className="tb-sel-l">{label}</span>
        <span className="tb-sel-v">{cur?.label}</span>
        <Icon name="chevD" size={16} />
      </button>
      {open && (
        <div className="tb-pop">
          {searchable && (
            <div className="tb-pop-q">
              <Icon name="ask" size={16} />
              <input
                ref={input}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setAt(0);
                }}
                placeholder={`${label} 이름 찾기`}
                aria-label={`${label} 이름 찾기`}
              />
            </div>
          )}
          <ul className="tb-pop-list" role="listbox" id={listId} aria-label={label}>
            {shown.map((o, i) => (
              <li key={o.value || '__all'} role="option" aria-selected={o.value === value}>
                <button type="button" className={i === at ? 'at' : ''} onMouseEnter={() => setAt(i)} onClick={() => pick(o.value)}>
                  <span className="tb-pop-ck">{o.value === value ? <Icon name="check" size={16} /> : null}</span>
                  <span className="tb-pop-n">{o.label}</span>
                  {o.hint ? <span className="tb-pop-h">{o.hint}</span> : null}
                </button>
              </li>
            ))}
            {!shown.length && <li className="tb-pop-none">찾는 {label}이 없어요</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ---------- 핵심 숫자 한 줄 띠: 이름(작게) → 값(크게) → 비교 ---------- */
export interface TbStat {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'up' | 'down';
}
export function TbStats({ items, size = 'l' }: { items: TbStat[]; /** s: 섹션 안에서 쓰는 한 단계 작은 띠 */ size?: 'l' | 's' }) {
  return (
    <dl className={`tb-stats ${size === 's' ? 'tb-stats-s' : ''}`} data-n={items.length}>
      {items.map((s, i) => (
        <div key={i} className="tb-stat">
          <dt>{s.label}</dt>
          <dd className={s.tone ? `tb-${s.tone}` : undefined}>{s.value}</dd>
          {s.sub ? <dd className="tb-stat-s">{s.sub}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/* ---------- 섹션: 제목 줄(제목 · 설명 · 그 섹션만의 조절) + 본문. 구분은 여백과 선 ---------- */
export function TbSection({
  title,
  note,
  actions,
  children,
  className,
}: {
  title: ReactNode;
  /** 제목 옆 한 줄 설명 (단위 · 출처) */
  note?: ReactNode;
  /** 이 섹션에만 적용되는 조절 */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`tb-sec ${className || ''}`}>
      <header className="tb-sec-h">
        <h2>{title}</h2>
        {note ? <p>{note}</p> : null}
        {actions ? <div className="tb-sec-a">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

/* ---------- 패널: 흰 면 한 장. 바탕(옅은 회색) 위에서 내용 덩어리를 나눈다 ---------- */
export function TbPanel({
  title,
  note,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  note?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`tb-panel ${className || ''}`}>
      {title ? (
        <header className="tb-sec-h">
          <h2>{title}</h2>
          {note ? <p>{note}</p> : null}
          {actions ? <div className="tb-sec-a">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

/* ---------- 오르내림: 색과 기호를 함께. 변화 없음은 회색 ---------- */
export function TbDelta({ v, digits = 1, chip }: { v: number | null | undefined; digits?: number; /** 옅은 바탕을 깐 이름표 모양 */ chip?: boolean }) {
  if (v == null || !isFinite(v)) return <span className="tb-delta tb-flat">—</span>;
  const r = Number(v.toFixed(digits));
  const cls = r > 0 ? 'tb-up' : r < 0 ? 'tb-down' : 'tb-flat';
  return (
    <span className={`tb-delta ${cls} ${chip ? 'tb-delta-chip' : ''}`}>
      {r ? (
        <svg className="tb-delta-i" viewBox="0 0 8 8" width="8" height="8" aria-hidden="true">
          <path d={r > 0 ? 'M4 1l3.5 6h-7z' : 'M4 7L.5 1h7z'} />
        </svg>
      ) : null}
      <span className="tb-sr">{r > 0 ? '오름' : r < 0 ? '내림' : '변화 없음'}</span>
      {Math.abs(r).toFixed(digits)}%
    </span>
  );
}

/* ---------- 작은 이름표 ---------- */
export function TbTag({ children, tone }: { children: ReactNode; tone?: 'info' | 'accent' | 'warn' }) {
  return <span className={`tb-tag ${tone ? `tb-tag-${tone}` : ''}`}>{children}</span>;
}

export { TbTrendChart, TbSpark, TbSplit, TbSplitTall, type TbTrendPoint } from './chart';
