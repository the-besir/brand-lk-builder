'use client';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@the-besir/ui';
import { useMe } from '@the-besir/web/client';

/** 빠른 추가: 버튼 하나를 누르면 메뉴가 열린다. 홈 인사말 줄과 휴대폰의 떠 있는 ＋ 가 같이 쓴다 */

/** 창에서 저장하면 홈이 다시 읽는다 */
export const HOME_CHANGED = 'lk-home-changed';
export const homeChanged = () => window.dispatchEvent(new Event(HOME_CHANGED));

const As = dynamic(() => import('./projx-dialogs').then((m) => m.AsReceiveDialog));
const Consult = dynamic(() => import('./projx-dialogs').then((m) => m.ConsultLogDialog));
const Memo = dynamic(() => import('./projx-dialogs').then((m) => m.MemoDialog));
const SiteLog = dynamic(() => import('./projx-dialogs').then((m) => m.SiteLogPickDialog));
const Check = dynamic(() => import('./board-checklist').then((m) => m.ChecklistAddDialog));
const Office = dynamic(() => import('./office-add-dialog').then((m) => m.OfficeAddDialog));
const Create = dynamic(() => import('./projx-create').then((m) => m.Create));

type Key = 'as' | 'consult' | 'memo' | 'check' | 'log' | 'event' | 'todo' | 'project';
const ITEMS: { key: Key; label: string; icon: IconName; need: string }[] = [
  { key: 'as', label: 'A/S 접수', icon: 'as', need: 'as' },
  { key: 'consult', label: '상담 기록', icon: 'consult', need: 'proj' },
  { key: 'memo', label: '메모', icon: 'note', need: 'proj' },
  { key: 'check', label: '체크리스트', icon: 'checkbox', need: 'proj' },
  { key: 'log', label: '현장일지', icon: 'camera', need: 'proj' },
  { key: 'event', label: '사무실 일정', icon: 'cal', need: 'office' },
  { key: 'todo', label: '할 일', icon: 'list', need: 'office' },
  { key: 'project', label: '새 프로젝트', icon: 'proj', need: 'proj' },
];

export function QuickDialog({ what, onClose }: { what: Key; onClose: () => void }) {
  const saved = () => {
    homeChanged();
  };
  const props = { onClose, onSaved: saved };
  if (what === 'as') return <As {...props} />;
  if (what === 'consult') return <Consult {...props} />;
  if (what === 'memo') return <Memo {...props} />;
  if (what === 'check') return <Check {...props} />;
  if (what === 'log') return <SiteLog {...props} />;
  if (what === 'project') return <Create close={onClose} />;
  return (
    <Office
      mode={what}
      onClose={onClose}
      onSaved={() => {
        saved();
        onClose();
      }}
    />
  );
}

export function QuickMenu({ fab }: { fab?: boolean }) {
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const [what, setWhat] = useState<Key | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', off);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const items = ITEMS.filter((i) => me?.access[i.need] === 'WRITE');
  if (!items.length) return null;
  return (
    <>
      <div className={`lk-quick ${fab ? 'fab' : ''}`} ref={ref}>
        <button type="button" className={fab ? 'plus' : 'btn acc'} aria-haspopup="menu" aria-expanded={open} aria-label={fab ? '빠른 추가' : undefined} onClick={() => setOpen(!open)}>
          <Icon name={fab && open ? 'x' : 'plus'} size={fab ? 24 : 18} />
          {!fab && '추가'}
        </button>
        {open && (
          <div className="lk-menu" role="menu">
            {items.map((i) => (
              <button
                key={i.key}
                type="button"
                role="menuitem"
                className={i.key === 'project' ? 'new' : ''}
                onClick={() => {
                  setOpen(false);
                  setWhat(i.key);
                }}
              >
                <Icon name={i.icon} size={18} />
                {i.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {what && <QuickDialog what={what} onClose={() => setWhat(null)} />}
    </>
  );
}
