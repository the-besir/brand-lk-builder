'use client';

import { ThemeButton } from '@the-besir/ui';
import { logout, useMe } from '@the-besir/web/client';

/** 회사 콘솔 맨 위 헤더: 로고 · 사용자 · 로그아웃 · 화면 모드 */
export function TopHeader() {
  const { me } = useMe();

  return (
    <header className="tophdr">
      <img className="blogo" src="/logo.png" alt="엘케이빌더" />
      <b>엘케이빌더</b>
      <span className="grow" />
      {me && <span className="sm mut">{me.user.name}</span>}
      <button className="btn sm ghost" onClick={() => void logout()}>
        로그아웃
      </button>
      <ThemeButton />
    </header>
  );
}
