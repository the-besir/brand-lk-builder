'use client';

import { useEffect, useState } from 'react';
import { Icon } from './icon';

/**
 * 기존 화면 모드: 밝게 · 어둡게 · 자동(한국 시간 7~19시 밝게).
 * 저장 키도 기존과 같은 kk.theme 을 쓴다.
 */
type ThemeMode = 'light' | 'dark' | 'auto';
const LABEL: Record<ThemeMode, string> = { light: '밝게', dark: '어둡게', auto: '자동' };
const NEXT: Record<ThemeMode, ThemeMode> = { auto: 'light', light: 'dark', dark: 'auto' };

function readMode(): ThemeMode {
  try {
    const m = localStorage.getItem('kk.theme');
    return m === 'dark' || m === 'auto' ? m : 'light';
  } catch {
    return 'light';
  }
}

function resolve(mode: ThemeMode): 'light' | 'dark' {
  if (mode !== 'auto') return mode;
  const hh =
    Number(
      new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hour12: false }).format(
        new Date(),
      ),
    ) % 24;
  return hh >= 7 && hh < 19 ? 'light' : 'dark';
}

function apply(mode: ThemeMode) {
  const t = resolve(mode);
  document.documentElement.setAttribute('data-theme', t);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f6f5f3' : '#08080a');
}

/** <head> 에 넣어 첫 화면부터 테마를 맞춘다(깜빡임 방지). */
export const themeInitScript = `(function(){try{var m=localStorage.getItem('kk.theme')||'light';var t=m;if(m==='auto'){var h=Number(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',hour:'numeric',hour12:false}).format(new Date()))%24;t=h>=7&&h<19?'light':'dark'}document.documentElement.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','light')}})();`;

export function ThemeButton() {
  const [mode, setMode] = useState<ThemeMode>('light');

  useEffect(() => {
    const m = readMode();
    setMode(m);
    apply(m);
    const timer = setInterval(() => apply(readMode()), 5 * 60_000);
    return () => clearInterval(timer);
  }, []);

  const cycle = () => {
    const n = NEXT[mode];
    try {
      localStorage.setItem('kk.theme', n);
    } catch {}
    setMode(n);
    apply(n);
  };

  return (
    <button className="themebtn" title={`화면: ${LABEL[mode]} (누르면 바뀜)`} onClick={cycle}>
      <Icon name={mode === 'light' ? 'sun' : mode === 'dark' ? 'moon' : 'auto'} size={17} />
    </button>
  );
}
