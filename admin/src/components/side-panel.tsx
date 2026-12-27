'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '@the-besir/ui';

/**
 * 목록 옆에 여는 패널. 뒤를 덮지 않아서 목록을 보며 하나씩 넘겨 볼 수 있다. (좁은 화면은 위에 겹치고, 휴대폰은 화면 전체)
 * 적다가 다른 것을 누르면 unsaved-guard 가 먼저 묻는다. 패널을 떠나는 버튼에는 data-leave 를 붙인다.
 */
export function SidePanel({
  label,
  nav,
  actions,
  footer,
  onClose,
  children,
}: {
  label: string;
  /** 앞뒤로 넘기기. at 은 0부터 */
  nav?: { group: string; at: number; total: number; onGo: (step: 1 | -1) => void };
  actions?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    // 안쪽 칸이 스스로 초점을 잡았으면 그대로 둔다
    if (!box.current?.contains(from)) box.current?.focus({ preventScroll: true });
    return () => {
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.tb-dp, .modal.show, .lk-ask')) onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <aside ref={box} className="lk-side" aria-label={label} tabIndex={-1}>
      <div className="hd">
        {nav && nav.at >= 0 && (
          <>
            <button className="ic" data-leave aria-label="이전" disabled={nav.at === 0} onClick={() => nav.onGo(-1)}>
              <Icon name="chevL" />
            </button>
            <button className="ic" data-leave aria-label="다음" disabled={nav.at === nav.total - 1} onClick={() => nav.onGo(1)}>
              <Icon name="chevR" />
            </button>
            <span className="sm mut">
              {nav.group} {nav.at + 1} / {nav.total}
            </span>
          </>
        )}
        <span className="grow" />
        {actions}
        <button className="ic" data-leave aria-label="닫기" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="bd">{children}</div>
      {footer && <div className="ft">{footer}</div>}
    </aside>
  );
}
