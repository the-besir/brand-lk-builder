'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ADMIN_MENUS, type AdminMenuKey } from '@the-besir/shared';
import { Icon, type IconName } from '@the-besir/ui';
import { useOutside } from './board-lib';
import { useCameFrom } from './came-from';

export interface HeadAct {
  key: string;
  icon: IconName;
  label: string;
  /** 휴대폰에서만 메뉴에 넣는 것 (PC 에서는 밖에 있다) */
  phone?: boolean;
  run: () => void;
}

/** ⋯ 메뉴 */
export function HeadMenu({ acts, label }: { acts: HeadAct[]; label: string }) {
  const [on, set] = useState(false);
  const box = useOutside(on, () => set(false));
  if (!acts.length) return null;
  return (
    <div className="lk-ph-more" ref={box}>
      <button type="button" className="btn ic" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={on} onClick={() => set(!on)}>
        <Icon name="more" size={18} />
      </button>
      {on && (
        <div className="lk-menu" role="menu">
          {acts.map((a) => (
            <button key={a.key} type="button" role="menuitem" className={a.phone ? 'ph' : ''} onClick={() => (set(false), a.run())}>
              <span>
                <Icon name={a.icon} size={18} />
                {a.label}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 현장에 들어온 곳으로 돌아가는 버튼. 모르면 현장 목록 */
export function ProjBack() {
  const from = useCameFrom(['/proj', '/proj/today', '/sched', '/lead', '/fin', '/exp', '/as', '/office', '/chat', '/vend', '/team', '/']);
  const seg = from?.split('?')[0]!.split('/')[1] ?? 'proj';
  const name = seg === 'proj' ? (from?.startsWith('/proj/today') ? '오늘 현장' : '현장 목록') : (ADMIN_MENUS[(seg || 'dash') as AdminMenuKey]?.label ?? '이전 화면');
  return (
    <Link href={from ?? '/proj'} className="btn ghost ic" aria-label={`${name}으로 돌아가기`} title={`${name}으로 돌아가기`}>
      <Icon name="chevL" size={20} />
    </Link>
  );
}

export interface HeadTab {
  key: string;
  label: string;
  lock?: boolean;
}
/** 현장 탭 줄: 메뉴 설정 순서대로 모두 한 줄에 늘어놓고, 넘치면 가로로 밀어서 본다. 고른 탭은 보이는 곳으로 */
export function ProjTabs({ tabs, active, onPick, settings }: { tabs: HeadTab[]; active: string; onPick: (k: string) => void; settings?: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('.tab.on');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  return (
    <div className="lk-ph-tabs">
      <div className="tabs lk-px-dtabs" ref={row}>
        {tabs.map((t) => (
          <button key={t.key} type="button" className={active === t.key ? 'tab on' : 'tab'} aria-current={active === t.key ? 'page' : undefined} onClick={() => onPick(t.key)}>
            {t.label}
            {t.lock && <Icon name="lock" size={14} className="lk-tablock" />}
          </button>
        ))}
      </div>
      <span className="grow" />
      {settings}
    </div>
  );
}
