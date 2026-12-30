'use client';

import { useEffect } from 'react';

/**
 * 휴대폰에서 떠 있는 둥근 버튼(빠른 추가 · AI 비서)이 카드 버튼 · 달력 칸을 가리지 않게,
 * 아래로 스크롤하는 동안은 body 에 fab-hide 를 붙여 숨기고 위로 올리거나 멈추면 다시 보인다
 */
export function FabHide() {
  useEffect(() => {
    let last = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = (e: Event) => {
      const el = e.target === document ? document.scrollingElement : (e.target as HTMLElement);
      if (!el) return;
      const y = el.scrollTop;
      const down = y > last + 4;
      const up = y < last - 4;
      last = y;
      if (down && y > 40) document.body.classList.add('fab-hide');
      else if (up) document.body.classList.remove('fab-hide');
      clearTimeout(idle);
      idle = setTimeout(() => document.body.classList.remove('fab-hide'), 1200);
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true });
      clearTimeout(idle);
      document.body.classList.remove('fab-hide');
    };
  }, []);
  return null;
}
