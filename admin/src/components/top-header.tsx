'use client';


import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon } from '@the-besir/ui';
import { AlertBell } from './lk-alerts';
import { PulseDot } from './lk-pulse';

/** 좁은 화면 맨 위 줄: 로고(홈) · 활동 현황 점 · 알림 종. 로그아웃은 더보기 판 맨 아래에 있다 (lk.css .tophdr) */
export function TopHeader() {
  // 프로젝트 상세에 있을 때는 회사 이름 대신 현장 이름(누르면 현장 전환)
  const [site, setSite] = useState('');
  useEffect(() => {
    const on = (e: Event) => setSite((e as CustomEvent<string>).detail);
    window.addEventListener('lk:site', on);
    return () => window.removeEventListener('lk:site', on);
  }, []);
  return (
    <header className="tophdr">
      <Link href="/" className="lk-home-link" aria-label="홈으로">
        <img className="blogo" src={'/logo.png'} alt="" />
        {!site && <b>엘케이빌더</b>}
      </Link>
      {site ? (
        <button type="button" className="lk-px-sw" aria-label={`${site}. 눌러서 현장 바꾸기`} onClick={() => window.dispatchEvent(new Event('lk:site-switch'))}>
          <b>{site}</b>
          <Icon name="chevD" size={18} />
        </button>
      ) : (
        <span className="grow" />
      )}
      <PulseDot />
      <AlertBell />
    </header>
  );
}
