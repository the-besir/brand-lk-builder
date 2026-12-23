'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ADMIN_MENU_GROUPS, ADMIN_MENUS, isCostMenu, type AdminMenuKey } from '@the-besir/shared';
import { Icon, type IconName } from '@the-besir/ui';
import { useMe } from '@the-besir/web/client';

const href = (k: AdminMenuKey) => (k === 'dash' ? '/' : `/${k}`);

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
  // 권한이 없는 메뉴와, 원가 열람 권한이 없으면 원가 메뉴를 숨긴다. 서버도 같은 규칙으로 막는다
  const canSee = (k: AdminMenuKey) =>
    !!me && (me.access[k] ?? 'NONE') !== 'NONE' && (!isCostMenu(k) || me.user.canSeeCost);
  const isDash = view === 'dash';
  const menu =
    pathname === '/proj/today'
      ? { title: '오늘 현장', sub: '오늘 공정 · 일지 · 입고 기다림 · 기한 다가온 손볼 곳 · 업체 평가를 현장마다 모아 바로 처리' }
      : view === 'more'
        ? null
        : ADMIN_MENUS[view];
  const bottom: { key: AdminMenuKey | 'more'; label: string; icon: IconName }[] = [
    { key: 'dash', label: '홈', icon: 'dash' },
    { key: 'lead', label: '문의', icon: 'lead' },
    { key: 'studio', label: '3D 상담', icon: 'studio' },
    { key: 'proj', label: '현장', icon: 'proj' },
    { key: 'more', label: '전체', icon: 'more' },
  ];
  const inBottom = bottom.some((b) => b.key === view);

  return (
    <div className="app with-top">
      <aside className="side">
        <div className="brand">
          <img className="blogo" src="/logo.png" alt="엘케이빌더" />
          <div>
            <b>엘케이빌더</b>
            <small>인테리어 시공 · 회사 콘솔</small>
          </div>
        </div>
        {ADMIN_MENU_GROUPS.filter((g) => g.keys.some(canSee)).map((g) => (
          <div key={g.label || 'top'}>
            {g.label && <div className="navlab">{g.label}</div>}
            {g.keys.filter(canSee).map((k) => (
              <Link key={k} href={href(k)} className={`nav ${view === k ? 'on' : ''}`}>
                <Icon name={k as IconName} />
                {ADMIN_MENUS[k].label}
              </Link>
            ))}
          </div>
        ))}
        <div className="sidefoot" />
      </aside>

      <main className={`main ${isDash ? 'is-dash' : ''}`}>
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
                {menu && <div className="sub">{menu.sub}</div>}
              </>
            )}
          </div>
          <div className="grow" />
        </div>
        {children}
      </main>

      <nav className="bnav2">
        {bottom.map((b) => (
          <button
            key={b.key}
            className={view === b.key || (b.key === 'more' && !inBottom) ? 'on' : ''}
            onClick={() => router.push(b.key === 'more' ? '/more' : href(b.key))}
          >
            <Icon name={b.icon} />
            {b.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
