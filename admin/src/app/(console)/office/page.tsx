'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon, type IconName } from '@the-besir/ui';
import { OfficeCalendar } from '@/components/office-calendar';
import { OfficeDrive } from '@/components/office-drive';
import { OfficeLeave } from '@/components/office-leave';
import { OfficeLogs } from '@/components/office-logs';
import { OfficeMemos } from '@/components/office-memos';
import { OfficeMsgs } from '@/components/office-msgs';
import { OfficeTodo } from '@/components/office-todo';
import {StaffRequests} from '@/components/staff-requests';
import { useOfficeBase, usePhone } from '@/components/office-lib';

const VIEWS = [
  { key: 'month', label: '월간 캘린더', short: '월간', icon: 'cal' },
  { key: 'week', label: '주간 보기', short: '주간', icon: 'sched' },
  { key: 'todo', label: '할 일', short: '할 일', icon: 'checkbox' },
  { key: 'leave', label: '연차', short: '연차', icon: 'sun' },
  { key: 'requests',label:'직원 승인',short:'승인',icon:'checkbox'},
  { key: 'logs', label: '현장일지 관리', short: '현장일지', icon: 'camera' },
  { key: 'msg', label: '알림톡', short: '알림톡', icon: 'send' },
  { key: 'drive', label: '드라이브', short: '드라이브', icon: 'folder', gap: true },
  { key: 'memo', label: '회사 메모', short: '회사 메모', icon: 'note' },
] as const satisfies readonly { key: string; label: string; short: string; icon: IconName; gap?: boolean }[];
type ViewKey = (typeof VIEWS)[number]['key'];
const isView = (v: string | null): v is ViewKey => VIEWS.some((x) => x.key === v);

/** 사무실: 팀 일정 · 할 일 · 연차와 회사 공용 도구(현장일지 관리 · 알림톡 · 드라이브 · 회사 메모) */
export default function OfficePage() {
  const { base, error, reload } = useOfficeBase();
  const phone = usePhone();
  const [view, setView] = useState<ViewKey>('month');

  // 주소의 ?view=todo 로 바로 열 수 있다
  useEffect(() => {
    const read = () => {
      const v = new URLSearchParams(window.location.search).get('view');
      setView(isView(v) ? v : 'month');
    };
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  const go = (v: ViewKey) => {
    setView(v);
    window.history.pushState(null, '', v === 'month' ? '/office' : `/office?view=${v}`);
  };
  // 휴대폰에는 주간 보기가 없다
  const shown = phone && view === 'week' ? 'month' : view;

  // 휴대폰의 가로 탭: 고른 탭이 화면 안에 오게
  useEffect(() => {
    const on = document.querySelector<HTMLElement>('.lk-of-nav .on');
    const nav = on?.parentElement;
    if (phone && on && nav) nav.scrollTo({ left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2 });
  }, [phone, shown]);

  return (
    <div className="lk-of">
      <nav className="lk-of-nav no-print" aria-label="사무실 보기">
        <span className="cap">보기</span>
        {VIEWS.map((v) => (
          <button key={v.key} type="button" className={`${shown === v.key ? 'on' : ''} ${'gap' in v && v.gap ? 'gap' : ''} ${v.key === 'week' ? 'no-phone' : ''}`} aria-current={shown === v.key ? 'page' : undefined} onClick={() => go(v.key)}>
            <Icon name={v.icon} size={18} />
            <span className="l">{v.label}</span>
            <span className="s">{v.short}</span>
            {v.key === 'todo' && !!base?.todoOpen && <span className="n">{base.todoOpen}</span>}
          </button>
        ))}
        <Link href="/team" className="gap">
          <Icon name="team" size={18} />
          <span className="l">팀 관리</span>
          <span className="s">팀 관리</span>
          <Icon name="arrowR" size={14} className="go" />
        </Link>
      </nav>
      <div className="lk-of-main">
        {!base ? (
          <p className="empty">{error ?? '불러오는 중이에요…'}</p>
        ) : shown === 'month' || shown === 'week' ? (
          <OfficeCalendar base={base} view={shown} onChanged={reload} />
        ) : shown === 'todo' ? (
          <OfficeTodo base={base} onChanged={reload} />
        ) : shown === 'leave' ? (
          <OfficeLeave base={base} onChanged={reload} />
        ) : shown === 'requests' ? (<StaffRequests/>) : shown === 'logs' ? (
          <OfficeLogs base={base} />
        ) : shown === 'msg' ? (
          <OfficeMsgs />
        ) : shown === 'drive' ? (
          <OfficeDrive />
        ) : (
          <OfficeMemos base={base} />
        )}
      </div>
    </div>
  );
}
