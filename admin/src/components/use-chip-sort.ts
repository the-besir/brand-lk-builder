'use client';

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * 라벨(칩) 순서를 끌어서 바꾸기. 마우스 · 터치 모두 포인터 이벤트로 받는다.
 * 각 칩에 bind(i) 를 펼쳐 넣고, 칩 안의 빼기 버튼에는 data-chip-x 를 붙인다.
 * 칩에 포커스가 있으면 ← · → 로도 옮긴다.
 */
export function useChipSort<T>(list: T[], onChange: (v: T[]) => void) {
  const [dragging, setDragging] = useState<number | null>(null);
  const cur = useRef<{ i: number; x: number; y: number; moved: boolean } | null>(null);
  const latest = useRef(list);
  latest.current = list;

  const moveTo = (from: number, to: number) => {
    const L = [...latest.current];
    if (to < 0 || to >= L.length || to === from) return false;
    const [x] = L.splice(from, 1);
    L.splice(to, 0, x);
    latest.current = L;
    onChange(L);
    return true;
  };

  const bind = (i: number) => ({
    'data-chip-i': i,
    'aria-grabbed': dragging === i,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('[data-chip-x]')) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      cur.current = { i, x: e.clientX, y: e.clientY, moved: false };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const c = cur.current;
      if (!c) return;
      if (!c.moved && Math.hypot(e.clientX - c.x, e.clientY - c.y) < 4) return;
      if (!c.moved) {
        c.moved = true;
        setDragging(c.i);
      }
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-chip-i]');
      const j = el ? Number(el.dataset.chipI) : NaN;
      if (Number.isInteger(j) && j !== c.i && moveTo(c.i, j)) {
        c.i = j;
        setDragging(j);
      }
    },
    onPointerUp: () => {
      cur.current = null;
      setDragging(null);
    },
    onPointerCancel: () => {
      cur.current = null;
      setDragging(null);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const j = i + (e.key === 'ArrowLeft' ? -1 : 1);
      const box = e.currentTarget.parentElement;
      if (moveTo(i, j)) requestAnimationFrame(() => box?.querySelector<HTMLElement>(`[data-chip-i="${j}"]`)?.focus());
    },
  });

  return { bind, dragging };
}
