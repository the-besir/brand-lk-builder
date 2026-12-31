'use client';

import { clearToast } from '@the-besir/ui';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * 휴대폰에서 떠 있는 둥근 버튼(빠른 추가 · AI 비서)이 카드 버튼 · 달력 칸을 가리지 않게,
 * 아래로 스크롤하는 동안은 body 에 fab-hide 를 붙여 숨기고 위로 올리거나 멈추면 다시 보인다
 */
export function FabHide() {
  // 다른 화면으로 넘어가면 앞 화면의 안내(토스트)를 지운다 (다음 화면까지 따라오지 않게)
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    clearToast();
  }, [path]);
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
