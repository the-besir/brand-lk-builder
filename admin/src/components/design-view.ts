'use client';

import { useSyncExternalStore } from 'react';

/**
 * 3D 카메라가 지금 어디서 어느 쪽을 보는지 (평면도 부채꼴용). 좌표는 평면 mm.
 * dx · dy 는 바라보는 방향(수평, 단위 벡터) — 위에서 똑바로 내려다볼 때는 0 · 0.
 * fov 는 가로 화각(라디안). 3D 화면이 그릴 때마다 알리고, 평면도는 구독만 한다(페이지를 거치지 않게).
 */
export interface ViewPose {
  x: number;
  y: number;
  dx: number;
  dy: number;
  fov: number;
  walking: boolean;
}

let pose: ViewPose | null = null;
const subs = new Set<() => void>();

export function setViewPose(p: ViewPose | null) {
  const o = pose;
  // 눈에 띄지 않는 변화(1cm · 0.3° 미만)는 알리지 않는다
  if (o && p && o.walking === p.walking && Math.abs(o.x - p.x) < 10 && Math.abs(o.y - p.y) < 10 && Math.abs(o.dx - p.dx) < 0.005 && Math.abs(o.dy - p.dy) < 0.005 && Math.abs(o.fov - p.fov) < 0.005) return;
  if (!o && !p) return;
  pose = p;
  for (const f of subs) f();
}

export function useViewPose() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => pose,
    () => null,
  );
}

/** 지금 카메라 자리 (구독 없이 한 번 읽기) */
export const viewPose = () => pose;
