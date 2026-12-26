'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { parseTimeText } from '@the-besir/shared';
import { Icon } from '@the-besir/ui';
import { timeLabel } from './office-lib';
import { hit } from './projx-kit';

/** 홈에서 부르는 창들이 같이 쓰는 칸: 글로 적는 시각, 찾아서 고르기 */

/** 시각을 글로 적는다(1013 · 2시반 · 오후 3). 값은 'HH:mm', 비어 있으면 '', 못 읽으면 bad(true) */
export function TimeText({ id, value, onChange, onBad, disabled, label, hint }: { id?: string; value: string; onChange: (v: string) => void; onBad?: (bad: boolean) => void; disabled?: boolean; label: string; hint?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText((t) => ((parseTimeText(t) ?? '') === value ? t : value));
  }, [value]);
  const time = parseTimeText(text);
  const bad = !!text.trim() && !time;
  return (
    <>
      <input
        id={id}
        value={text}
        disabled={disabled}
        maxLength={20}
        placeholder="예: 1013, 2시반, 오후 3"
        aria-label={label}
        aria-invalid={bad}
        onChange={(e) => {
          const t = e.target.value;
          const v = parseTimeText(t);
          setText(t);
          onChange(v ?? '');
          onBad?.(!!t.trim() && !v);
        }}
      />
      {(text.trim() || hint) && !disabled && <p className={`lk-tt ${bad ? 'bad' : ''}`}>{bad ? '시간을 읽지 못했어요.' : time ? `${timeLabel(time)}(${time})로 저장돼요.` : hint}</p>}
    </>
  );
}

/** 이름 · 초성으로 찾아 하나 고르기 */
export function FindSelect({ id, value, options, onChange, disabled, none = '고르지 않음', label }: { id?: string; value: string; options: { id: string; name: string; sub?: string | null }[]; onChange: (id: string) => void; disabled?: boolean; none?: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const cur = options.find((o) => o.id === value);
  const shown = useMemo(() => options.filter((o) => hit(o.name, q) || hit(o.sub, q)), [options, q]);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 창까지 닫히지 않게 목록만 접는다
      e.stopImmediatePropagation();
      setOpen(false);
    };
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', off);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setQ('');
  };
  return (
    <div className="lk-fs" ref={box}>
      <button id={id} type="button" className="now" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}, ${cur?.name ?? none}`} onClick={() => setOpen(!open)}>
        <span>{cur?.name ?? none}</span>
        <Icon name="chevD" size={16} />
      </button>
      {open && (
        <div className="pop">
          <input data-guard-skip autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 초성으로 찾기" aria-label={`${label} 찾기`} />
          <div role="listbox" aria-label={label}>
            {!q && (
              <button type="button" role="option" aria-selected={!value} onClick={() => pick('')}>
                {none}
              </button>
            )}
            {shown.map((o) => (
              <button key={o.id} type="button" role="option" aria-selected={o.id === value} onClick={() => pick(o.id)}>
                <span className="grow">
                  {o.name}
                  {o.sub && <small>{o.sub}</small>}
                </span>
                {o.id === value && <Icon name="check" size={16} />}
              </button>
            ))}
            {!shown.length && <p className="sm mut">찾는 이름이 없어요.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
