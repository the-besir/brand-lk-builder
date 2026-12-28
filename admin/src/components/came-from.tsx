'use client';

import { Suspense, useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * 들어온 곳 기억하기. 3D 시안 · 견적서처럼 화면을 다 쓰는 곳의 나가기 버튼이 원래 있던 자리로 돌아가게 한다.
 * 탭마다 따로 기억하고(sessionStorage), 새로고침해도 남는다. 주소를 바로 연 경우처럼 모르면 null.
 */
const HERE = 'lk-here';
const PREV = 'lk-prev';
const FROM = 'lk-from:';

const read = (k: string) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    sessionStorage.setItem(k, v);
  } catch {
    /* 저장이 막힌 브라우저는 정해 둔 곳으로 나간다 */
  }
};
/** 같은 화면으로 볼 묶음. 견적은 차수를 바꾸면 주소도 바뀐다 */
const place = (url: string) => {
  const p = url.split('?')[0]!;
  // 현장을 바꿔 봐도 들어온 곳은 그대로 둔다
  if (p.startsWith('/proj/') && p !== '/proj/today') return '/proj/*';
  // 손님 상담 창 (새 창)
  if (p.startsWith('/consult/')) return '/consult/*';
  return ['/studio/est', '/studio/design'].find((g) => p.startsWith(`${g}/`)) ?? p;
};

function Trail() {
  const path = usePathname();
  const q = useSearchParams().toString();
  useEffect(() => {
    const now = q ? `${path}?${q}` : path;
    const here = read(HERE);
    if (here && place(here) !== place(now)) write(PREV, here);
    write(HERE, now);
  }, [path, q]);
  return null;
}
/** 콘솔 틀에 한 번만 둔다 */
export function RouteTrail() {
  return (
    <Suspense>
      <Trail />
    </Suspense>
  );
}

/** 바로 앞에 보던 화면의 주소 */
export function lastPlace() {
  const me = place(location.pathname);
  return [read(HERE), read(PREV)].find((u) => u && place(u) !== me) ?? null;
}

/** bases 의 '/proj/*' 는 현장 상세, '/studio/design' · '/studio/est' 는 그 아래 화면 모두 */
const under = (url: string, bases: string[]) => bases.includes(place(url));

/** 이 화면에 들어온 곳. bases: 돌아갈 곳으로 받아 줄 화면 */
export function useCameFrom(bases: string[]) {
  const [from, setFrom] = useState<string | null>(null);
  const key = bases.join();
  useEffect(() => {
    const me = place(location.pathname);
    const saved = read(FROM + me);
    const last = lastPlace();
    let to = saved;
    if (last && under(last, key.split(','))) {
      const u = new URL(last, location.origin);
      // 여기서 들어갔다가 되돌아온 것이면 맨 처음 들어온 곳을 그대로 둔다
      const returned = place(u.searchParams.get('ret') ?? '') === me || place(read(FROM + place(last)) ?? '') === me;
      if (!returned) {
        // 예전 견적 탭 주소는 견적 화면으로 다시 보내므로 상담 옆 패널로 돌아간다
        if (u.searchParams.get('tab') === 'est') {
          u.searchParams.delete('tab');
          u.searchParams.delete('est');
        }
        to = u.pathname + u.search;
        write(FROM + me, to);
      }
    }
    setFrom(to);
  }, [key]);
  return from;
}
