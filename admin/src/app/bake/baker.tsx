'use client';

import { useEffect, useRef, useState } from 'react';
import { panoHash, staleRooms, type DesignData } from '@the-besir/shared';
import { Design3D, preloadPhotos, type Design3DHandle } from '@/components/design-3d';

/**
 * 맥미니 굽기 페이지: /bake?job=…&key=…&api=… (수집기가 연다)
 * 서버에서 시안을 받아 다시 구울 방을 하나씩 360° 로 굽고 올린다. 다 굽고 나서 시안이 그새 바뀌었으면 한 번 더 본다.
 * 수집기는 window.__bake.state 가 'done' · 'error' 가 될 때까지 기다린다.
 */
type BakeView = { designId: string; data: DesignData; photos: Record<string, string | null>; panos: { roomId: string; x: number; y: number; hash: string }[] };
type State = { state: 'loading' | 'baking' | 'done' | 'error'; msg: string; baked: number };

declare global {
  interface Window {
    __bake?: State;
  }
}

export default function Baker() {
  const q = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const job = q.get('job') ?? '';
  const key = q.get('key') ?? '';
  const api = (q.get('api') ?? '').replace(/\/+$/, '');
  const view3d = useRef<Design3DHandle>(null);
  const [v, setV] = useState<BakeView | null>(null);
  const [st, setSt] = useState<State>({ state: 'loading', msg: '시안 받는 중', baked: 0 });
  const set = (s: State) => {
    window.__bake = s;
    setSt(s);
  };

  const call = async <T,>(path: string, body?: unknown): Promise<T> => {
    const r = await fetch(`${api}/api/v1/bake/${job}${path}?key=${encodeURIComponent(key)}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`서버 ${r.status} ${(await r.text()).slice(0, 200)}`);
    return (await r.json()) as T;
  };
  const load = async () => {
    const r = await call<BakeView>('');
    // 마감재 사진을 다 받아 둔 뒤에 장면을 짓는다 (사진 없이 구우면 마감이 빠진다)
    await preloadPhotos(Object.values(r.photos).filter((u): u is string => !!u));
    return r;
  };

  useEffect(() => {
    window.__bake = st;
    if (!job || !key || !api) return set({ state: 'error', msg: 'job · key · api 가 없어요', baked: 0 });
    load().then(setV, (e: Error) => set({ state: 'error', msg: e.message, baked: 0 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!v) return;
    let stop = false;
    (async () => {
      let cur = v;
      let baked = 0;
      // 장면이 다 지어지게 잠깐
      await new Promise((ok) => setTimeout(ok, 1500));
      for (let round = 0; round < 3 && !stop; round++) {
        const todo = staleRooms(cur.data, cur.panos);
        if (!todo.length) break;
        for (const r of todo) {
          if (stop) return;
          set({ state: 'baking', msg: `${r.name} 굽는 중`, baked });
          await call('/progress', { room: r.name, pct: 0 });
          let last = -1;
          const res = await view3d.current!.bake(r.id, {
            timer: true,
            onProgress: (pct) => {
              const k = Math.floor(pct * 5);
              if (k !== last) {
                last = k;
                void call('/progress', { room: r.name, pct }).catch(() => undefined);
              }
            },
          });
          const up = await call<{ id: string; uploadUrl: string }>('/upload', { size: res.blob.size });
          const fd = new FormData();
          fd.append('cacheControl', '3600');
          fd.append('', new File([res.blob], 'pano.jpg', { type: 'image/jpeg' }), 'pano.jpg');
          const put = await fetch(up.uploadUrl, { method: 'PUT', body: fd });
          if (!put.ok) throw new Error(`그림을 올리지 못했어요 (저장소 ${put.status})`);
          await call('/pano', { fileId: up.id, roomId: r.id, x: res.x, y: res.y, hash: panoHash(cur.data, r) });
          baked++;
        }
        // 굽는 사이 시안이 저장되어 바뀌었을 수 있다: 다시 받아 남은 방을 본다
        cur = await load();
        if (JSON.stringify(cur.data) !== JSON.stringify(v.data)) {
          setV(cur);
          return;
        }
      }
      set({ state: 'done', msg: `${baked}개 방을 구웠어요`, baked });
    })().catch((e: Error) => set({ state: 'error', msg: e.message, baked: 0 }));
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);

  return (
    <div style={{ padding: 16, fontFamily: 'system-ui' }}>
      <div id="bake-state" style={{ marginBottom: 8 }}>
        {st.state} · {st.msg}
      </div>
      {v && (
        <div style={{ width: 640 }}>
          <Design3D ref={view3d} data={v.data} photos={v.photos} selected={null} lowWalls={false} onPick={() => undefined} height={360} />
        </div>
      )}
    </div>
  );
}
