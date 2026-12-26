'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '@the-besir/ui';
import type { OfMember } from './office-lib';

/** 성 한 글자 동그라미 */
export function Who({ name, tone }: { name: string; tone?: { bg: string; fg: string } }) {
  return (
    <i className="lk-of-av" style={tone ? { background: tone.bg, color: tone.fg } : undefined} aria-hidden="true">
      {name.slice(0, 1)}
    </i>
  );
}

/** 누르면 아래에 뜨는 작은 판. 바깥을 누르거나 Esc 로 닫힌다 */
export function Pop({ label, icon, on, count, title, align = 'left', children }: { label: ReactNode; icon?: IconName; on?: boolean; count?: number; title?: string; align?: 'left' | 'right'; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <span className="lk-of-pop" ref={ref}>
      <button type="button" className={`btn sm ${on ? 'on' : ''}`} aria-expanded={open} title={title} onClick={() => setOpen((v) => !v)}>
        {icon && <Icon name={icon} size={16} />}
        {label}
        {count ? <span className="n">{count}</span> : null}
        <Icon name="chevD" size={14} />
      </button>
      {open && <div className={`pan ${align}`}>{children(() => setOpen(false))}</div>}
    </span>
  );
}

/** 담당자 고르는 칩 줄: 전체 · 직원마다 · 담당 미지정. 값은 고른 id 들 ('none' = 담당 미지정), 비어 있으면 전체 */
export const NONE = 'none';
export function PeopleChips({ members, value, onChange, extra }: { members: OfMember[]; value: string[]; onChange: (v: string[]) => void; extra?: ReactNode }) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="lk-of-chips" role="group" aria-label="담당자로 보기">
      <button type="button" className={`chip ${!value.length ? 'on' : ''}`} aria-pressed={!value.length} onClick={() => onChange([])}>
        전체
      </button>
      {members.map((m) => (
        <button key={m.id} type="button" className={`chip ${value.includes(m.id) ? 'on' : ''}`} aria-pressed={value.includes(m.id)} onClick={() => toggle(m.id)}>
          {m.name}
          {m.jobRole && <span className="j">{m.jobRole}</span>}
        </button>
      ))}
      <button type="button" className={`chip ${value.includes(NONE) ? 'on' : ''}`} aria-pressed={value.includes(NONE)} onClick={() => toggle(NONE)}>
        담당 미지정
      </button>
      {extra && (
        <>
          <span className="bar" aria-hidden="true" />
          {extra}
        </>
      )}
    </div>
  );
}

/** 고른 담당자에 맞는지. allStaff 는 누구에게나 맞는다 */
export const matchPeople = (filter: string[], ids: string[], allStaff = false) =>
  !filter.length || allStaff || (ids.length ? ids.some((id) => filter.includes(id)) : filter.includes(NONE));

/** 인쇄 / PDF 로 저장 (브라우저 인쇄 창) */
export function PrintButton({ title, small }: { title?: string; small?: boolean }) {
  return (
    <button type="button" className="btn sm no-print" aria-label={small ? '인쇄 / PDF' : undefined} title={title ?? '인쇄하거나 PDF 로 저장해요'} onClick={() => window.print()}>
      <Icon name="printer" size={16} />
      {!small && '인쇄 / PDF'}
    </button>
  );
}
