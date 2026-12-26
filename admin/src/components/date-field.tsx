'use client';

import './date-field.css';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@the-besir/ui';

/**
 * 2차 날짜 고르기 (2026-12-20 6차 검토 '달력 아이콘 누르면 나오는 달력을 디자인 시스템에 맞춰 다시, PC · 모바일 다').
 * 브라우저 기본 <input type="date"> 대신 쓴다. 값은 그대로 'YYYY-MM-DD' 글자.
 *  - 넓은 화면: 칸 바로 아래 뜨는 달력 (폭 304, 칸 40)
 *  - 휴대폰 폭(≤860): 아래에서 올라오는 판 (칸 44, 아래 탭 위로)
 *  - 키보드: 화살표로 날 옮기기 · PageUp/Down 달 넘기기 · Enter 고르기 · Esc 닫기
 */
type Props = {
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  /** 화면 읽기 프로그램용 이름 (예: 시작 날짜) */
  ariaLabel?: string;
  placeholder?: string;
  /** 지우기 단추를 둘지 (빈 값이 되는 칸) */
  clearable?: boolean;
  className?: string;
  id?: string;
  /** 폼으로 보낼 때 이름 (숨은 칸으로 같이 보낸다) */
  name?: string;
  disabled?: boolean;
};

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const z = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
const parse = (s: string | undefined): Date | null => {
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d: Date, n: number) => {
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  return new Date(t.getFullYear(), t.getMonth(), Math.min(d.getDate(), last));
};
/** 칸에 보이는 글: 2026. 12. 20 (일) */
export const dateLabel = (s: string) => {
  const d = parse(s);
  return d ? `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()} (${WD[d.getDay()]})` : '';
};

const PHONE = '(max-width: 860px)';
function usePhone() {
  const [p, setP] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(PHONE);
    const f = () => setP(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  return p;
}

export function DateField({ value, onChange, min, max, ariaLabel, placeholder = '날짜 고르기', clearable, className, id, name, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const phone = usePhone();
  const txt = dateLabel(value);
  return (
    <>
      <button
        ref={btn}
        id={id}
        type="button"
        className={`tb-in tb-df ${txt ? '' : 'is-empty'} ${className ?? ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ? `${ariaLabel}${txt ? `, ${txt}` : ''}` : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="cal" size={16} />
        <span className="tb-df-v">{txt || placeholder}</span>
      </button>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      {open ? (
        <DatePop
          anchor={btn}
          phone={phone}
          value={value}
          min={min}
          max={max}
          title={ariaLabel ?? '날짜 고르기'}
          clearable={clearable}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
            btn.current?.focus();
          }}
          onClose={() => {
            setOpen(false);
            btn.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}

/** 날짜 + 시간 (예약 시각처럼 'YYYY-MM-DDTHH:mm' 한 글자로 다룰 때) */
export function DateTimeField({ value, onChange, min, ariaLabel, className, disabled }: { value: string; onChange: (v: string) => void; min?: string; ariaLabel?: string; className?: string; disabled?: boolean }) {
  const d = value.slice(0, 10);
  const t = value.slice(11, 16) || '09:00';
  return (
    <span className={`tb-dtf ${className ?? ''}`}>
      <DateField value={d} min={min?.slice(0, 10)} ariaLabel={ariaLabel ? `${ariaLabel} 날짜` : '날짜'} clearable disabled={disabled} onChange={(v) => onChange(v ? `${v}T${t}` : '')} />
      <TimeField className="tb-dtf-t" ariaLabel={ariaLabel ? `${ariaLabel} 시간` : '시간'} disabled={disabled} value={t} onChange={(v) => onChange(`${d || iso(new Date())}T${v}`)} />
    </span>
  );
}

/** 시간 고르기: 브라우저 시계 대신 10분 단위 목록 (오전 9:00 처럼 보인다) */
const TIMES = Array.from({ length: 144 }, (_, i) => `${z(Math.floor(i / 6))}:${z((i % 6) * 10)}`);
export const timeLabel = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${z(m)}`;
};
export function TimeField({ value, onChange, ariaLabel, className, disabled }: { value: string; onChange: (v: string) => void; ariaLabel?: string; className?: string; disabled?: boolean }) {
  const list = TIMES.includes(value) || !value ? TIMES : [...TIMES, value].sort();
  return (
    <span className={`tb-tf ${className ?? ''}`}>
      <select className="tb-in" disabled={disabled} aria-label={ariaLabel ?? '시간'} value={value} onChange={(e) => onChange(e.target.value)}>
        {list.map((t) => (
          <option key={t} value={t}>
            {timeLabel(t)}
          </option>
        ))}
      </select>
      <Icon name="chevD" size={16} />
    </span>
  );
}

function DatePop({
  anchor,
  phone,
  value,
  min,
  max,
  title,
  clearable,
  onPick,
  onClose,
}: {
  anchor: React.RefObject<HTMLButtonElement | null>;
  phone: boolean;
  value: string;
  min?: string;
  max?: string;
  title: string;
  clearable?: boolean;
  onPick: (v: string) => void;
  onClose: () => void;
}) {
  const today = useMemo(() => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()), []);
  const sel = parse(value);
  const lo = parse(min);
  const hi = parse(max);
  const [focus, setFocus] = useState<Date>(sel ?? (hi && hi < today ? hi : lo && lo > today ? lo : today));
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const tid = useId();
  const out = (d: Date) => (lo && d < lo) || (hi && d > hi);

  // 넓은 화면: 칸 아래(모자라면 위)에 붙인다
  useLayoutEffect(() => {
    if (phone) return;
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      const h = box.current?.offsetHeight ?? 360;
      if (!r) return;
      const W = 304;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8));
      const below = r.bottom + 8 + h < window.innerHeight;
      setPos({ top: below ? r.bottom + 8 : Math.max(8, r.top - 8 - h), left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, phone]);

  // 밖을 누르면 닫는다 · 열리면 고른 날(없으면 오늘)에 초점
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [anchor, onClose]);
  useEffect(() => {
    grid.current?.querySelector<HTMLButtonElement>('[data-f="1"]')?.focus({ preventScroll: true });
  }, [focus]);

  const y = focus.getFullYear();
  const m = focus.getMonth();
  const first = new Date(y, m, 1);
  const days = new Date(y, m + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(first.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => new Date(y, m, i + 1))];
  while (cells.length % 7) cells.push(null);
  const prevOk = !lo || new Date(y, m, 0) >= lo;
  const nextOk = !hi || new Date(y, m + 1, 1) <= hi;

  const key = (e: KeyboardEvent) => {
    const mv: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focus, -1),
      ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, -1),
      PageDown: () => addMonths(focus, 1),
      Home: () => addDays(focus, -focus.getDay()),
      End: () => addDays(focus, 6 - focus.getDay()),
    };
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (mv[e.key]) {
      e.preventDefault();
      setFocus(mv[e.key]());
    }
  };

  const body = (
    <div
      ref={box}
      className={`tb tb-dp ${phone ? 'is-sheet' : ''}`}
      role="dialog"
      aria-modal={phone ? 'true' : undefined}
      aria-labelledby={tid}
      style={!phone && pos ? { top: pos.top, left: pos.left } : !phone ? { visibility: 'hidden' } : undefined}
      onKeyDown={key}
    >
      {phone ? (
        <p className="tb-dp-t" id={tid}>
          {title}
        </p>
      ) : (
        <span className="tb-sr" id={tid}>
          {title}
        </span>
      )}
      <div className="tb-dp-h">
        <button type="button" className="tb-dp-nav" aria-label="지난달" disabled={!prevOk} onClick={() => setFocus(addMonths(focus, -1))}>
          <Icon name="chevL" size={18} />
        </button>
        <b aria-live="polite">
          {y}년 {m + 1}월
        </b>
        <button type="button" className="tb-dp-nav" aria-label="다음 달" disabled={!nextOk} onClick={() => setFocus(addMonths(focus, 1))}>
          <Icon name="chevR" size={18} />
        </button>
      </div>
      <div className="tb-dp-w" aria-hidden="true">
        {WD.map((w, i) => (
          <span key={w} className={i === 0 ? 'is-sun' : i === 6 ? 'is-sat' : ''}>
            {w}
          </span>
        ))}
      </div>
      <div className="tb-dp-g" ref={grid} role="grid" aria-label={`${y}년 ${m + 1}월`}>
        {cells.map((d, i) =>
          d ? (
            <button
              key={i}
              type="button"
              role="gridcell"
              tabIndex={iso(d) === iso(focus) ? 0 : -1}
              data-f={iso(d) === iso(focus) ? '1' : undefined}
              className={[
                'tb-dp-d',
                sel && iso(d) === iso(sel) ? 'is-sel' : '',
                iso(d) === iso(today) ? 'is-today' : '',
                d.getDay() === 0 ? 'is-sun' : d.getDay() === 6 ? 'is-sat' : '',
              ].join(' ')}
              aria-selected={sel ? iso(d) === iso(sel) : false}
              aria-current={iso(d) === iso(today) ? 'date' : undefined}
              aria-label={`${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일${iso(d) === iso(today) ? ', 오늘' : ''}`}
              disabled={!!out(d)}
              onClick={() => onPick(iso(d))}
            >
              {d.getDate()}
            </button>
          ) : (
            <span key={i} className="tb-dp-x" />
          ),
        )}
      </div>
      <div className="tb-dp-f">
        <button type="button" className="tb-btn tb-btn-text" disabled={!!out(today)} onClick={() => onPick(iso(today))}>
          오늘
        </button>
        {clearable && value ? (
          <button type="button" className="tb-btn tb-btn-text" onClick={() => onPick('')}>
            지우기
          </button>
        ) : null}
        {phone ? (
          <button type="button" className="tb-btn tb-dp-close" onClick={onClose}>
            닫기
          </button>
        ) : null}
      </div>
    </div>
  );
  return createPortal(phone ? <div className="tb-dp-bg">{body}</div> : body, document.body);
}

type InputLike = { value?: string; onChange?: (e: { target: { value: string } }) => void; disabled?: boolean; min?: string; max?: string; id?: string; style?: CSSProperties; 'aria-label'?: string; title?: string };
/** 브라우저 기본 <input type="date"> 자리에 그대로 넣는 껍데기. onChange 는 e.target.value 로 받는다 */
export function DateInput({ value, onChange, style, title, 'aria-label': label, ...rest }: InputLike) {
  return (
    <span className="tb lk-df" style={style}>
      <DateField value={value ?? ''} onChange={(v) => onChange?.({ target: { value: v } })} ariaLabel={label ?? title} clearable {...rest} />
    </span>
  );
}

/** <input type="datetime-local"> 자리에 넣는 껍데기. 값은 'YYYY-MM-DDTHH:mm' */
export function DateTimeInput({ value, onChange, style, title, disabled, 'aria-label': label }: InputLike) {
  return (
    <span className="tb lk-df" style={style}>
      <DateTimeField value={value ?? ''} onChange={(v) => onChange?.({ target: { value: v } })} ariaLabel={label ?? title} disabled={disabled} />
    </span>
  );
}

/** <input type="time"> 자리에 넣는 껍데기. 값은 'HH:mm' */
export function TimeInput({ value, onChange, style, title, disabled, 'aria-label': label }: InputLike) {
  return (
    <span className="tb lk-df" style={style}>
      <TimeField value={value ?? ''} onChange={(v) => onChange?.({ target: { value: v } })} ariaLabel={label ?? title} disabled={disabled} />
    </span>
  );
}
