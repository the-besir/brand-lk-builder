'use client';

import { useState } from 'react';
import { AlertBell } from './lk-alerts';
import { Footer, MoreSheet, canSeeMenu, menuHref as href } from './lk-more';
import { NoticeBand } from './lk-notice';
import { FeedbackButton, PulseDot } from './lk-pulse';
import { QuickMenu } from './lk-quick';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ADMIN_MENU_GROUPS, ADMIN_MENUS, type AdminMenuKey } from '@the-besir/shared';
import { Icon, type IconName } from '@the-besir/ui';
import { logout, useMe } from '@the-besir/web/client';

function currentMenu(pathname: string): AdminMenuKey | 'more' {
  const seg = pathname.split('/')[1];
  if (!seg) return 'dash';
  if (seg === 'more') return 'more';
  return (seg in ADMIN_MENUS ? seg : 'dash') as AdminMenuKey;
}

function greeting() {
  const hr = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hour12: false }).format(new Date()),
  ) % 24;
  if (hr < 6) return '늦은 밤이에요';
  if (hr < 11) return '좋은 아침이에요';
  if (hr < 14) return '점심 맛있게 드세요';
  if (hr < 18) return '좋은 오후예요';
  return '오늘도 수고 많으셨어요';
}

/** 콘솔 레이아웃: 왼쪽 사이드바 + 본문, 좁은 화면에서는 하단바(기존 ERP: 홈 · 문의 · 3D 상담 · 현장 · 전체). */
export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { me } = useMe();
  const view = currentMenu(pathname);
  const [more, setMore] = useState(false);
  const canSee = (k: AdminMenuKey) => canSeeMenu(me, k);
  const alerts = pathname === '/notifications';
  const isDash = view === 'dash' && !alerts;
  const menu =
    pathname === '/proj/today'
      ? { title: '오늘 현장', sub: '오늘 공정 · 일지 · 입고 기다림 · 기한 다가온 손볼 곳 · 업체 평가를 현장마다 모아 바로 처리' }
      : alerts
        ? { title: '알림', sub: '' }
      : view === 'more'
        ? null
        : ADMIN_MENUS[view];
  const tabs: { key: AdminMenuKey | 'more'; label: string; icon: IconName }[] = [
    { key: 'dash', label: '홈', icon: 'dash' },
    { key: 'sched', label: '일정', icon: 'sched' },
    { key: 'office', label: '사무실', icon: 'office' },
    // 지출을 못 보는 사람에게는 그 자리에 프로젝트를 둔다
    canSee('exp') ? { key: 'exp', label: '지출', icon: 'exp' } : { key: 'proj', label: '프로젝트', icon: 'proj' },
    { key: 'more', label: '더보기', icon: 'more' },
  ];
  const bottom = tabs.filter((b) => b.key === 'more' || !me || canSee(b.key));
  const inBottom = bottom.some((b) => b.key === view);

  return (
    <div className="app">
      <aside className="side">
        <div className="brand">
          <Link href="/" className="lk-home-link" aria-label="홈으로">
            <img className="blogo" src={'/logo.png'} alt="" />
            <span>
              <b>엘케이빌더</b>
              <small>회사 콘솔</small>
            </span>
          </Link>
          <PulseDot />
          <AlertBell />
        </div>
        {ADMIN_MENU_GROUPS.filter((g) => g.keys.some(canSee)).map((g) => (
          <div key={g.label || 'top'}>
            {g.label && <div className="navlab">{g.label}</div>}
            {g.keys.filter(canSee).map((k) => (
              <Link key={k} href={href(k)} className={`nav ${view === k && !alerts ? 'on' : ''}`} aria-current={view === k && !alerts ? 'page' : undefined}>
                <Icon name={k as IconName} />
                {ADMIN_MENUS[k].label}
              </Link>
            ))}
          </div>
        ))}
        {me && (
          <div className="sidefoot">
            <b>{me.user.name}</b>
            <button className="btn sm ghost" data-leave onClick={() => void logout()} aria-label="로그아웃" title="로그아웃">
              <Icon name="logout" size={18} />
            </button>
          </div>
        )}
      </aside>

      <main className={`main ${isDash ? 'is-dash' : ''}`}>
        <NoticeBand />
        <div className="top">
          <div>
            {isDash ? (
              <>
                <div className="hi">
                  {greeting()}
                  {me ? `, ${me.user.name}님` : ''}
                </div>
                <h1>엘케이빌더</h1>
              </>
            ) : (
              <>
                <h1>{menu?.title ?? '전체 메뉴'}</h1>
              </>
            )}
          </div>
          <div className="grow" />
        </div>
        {children}
        <Footer />
      </main>
      <QuickMenu fab />
      <FeedbackButton />

      <nav className="bnav2">
        {bottom.map((b) => (
          <button
            key={b.key}
            className={(b.key === 'more' ? more || !inBottom || alerts : view === b.key && !alerts && !more) ? 'on' : ''}
            aria-haspopup={b.key === 'more' ? 'dialog' : undefined}
            onClick={() => (b.key === 'more' ? setMore(true) : router.push(href(b.key)))}
          >
            <Icon name={b.icon} />
            {b.label}
          </button>
        ))}
      </nav>
      {more && <MoreSheet onClose={() => setMore(false)} />}
    </div>
  );
}
