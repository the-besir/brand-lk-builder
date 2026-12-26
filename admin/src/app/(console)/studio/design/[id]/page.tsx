'use client';

import Link from 'next/link';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CATEGORY_PATTERN,
  DESIGN_FURNITURE,
  DESIGN_FURNITURE_GROUPS,
  DESIGN_FURNITURE_KEYS,
  DESIGN_MAX_ITEMS,
  DESIGN_MAX_OPENINGS,
  DESIGN_MAX_ROOMS,
  DESIGN_MAX_SHOTS,
  DESIGN_OPENINGS,
  DESIGN_OPENING_KEYS,
  isDoorKind,
  DESIGN_PATTERNS,
  DESIGN_PATTERN_KEYS,
  DESIGN_ROOM_KINDS,
  DESIGN_ROOM_KIND_KEYS,
  DESIGN_SURFACES,
  DESIGN_SURFACE_KEYS,
  DESIGN_DEFAULT_H,
  autoOpenings,
  bbox,
  defaultFinish,
  designQty,
  fitToWall,
  itemFoot,
  lShape,
  rotateItem,
  setItemSize,
  snapItem,
  rectPts,
  roomQty,
  type DesignData,
  type DesignFinish,
  type DesignFurnitureGroup,
  type DesignFurnitureKind,
  type DesignItem,
  type DesignPattern,
  type DesignOpening,
  type DesignOpeningKind,
  type DesignRoom,
  type DesignRoomKind,
  type DesignSurface,
} from '@the-besir/shared';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { Design3D, type Design3DHandle } from '@/components/design-3d';
import { DesignPlan, longestEdgeMid } from '@/components/design-plan';
import { patternThumb } from '@/components/design-tex';
import { furnitureThumb } from '@/components/design-furniture';
import { panoHash, panoSpotList } from '@/components/design-pano';
import { uploadDesignPano } from '@/components/interior';

type Menu = 'furn' | 'build' | 'rooms' | 'qty' | 'shots' | 'help' | 'source';

export interface DesignMat {
  id: string;
  category: string;
  brand: string | null;
  name: string;
  spec: string | null;
  unit: string;
  price: number;
  photoUrl: string | null;
}
interface DesignView {
  id: string;
  name: string;
  shared: boolean;
  lead: { id: string; name: string; areaPyeong: number | null; siteName: string | null };
  data: DesignData;
  materials: DesignMat[];
  shots: { id: string; kind: 'capture' | 'render'; caption: string | null; url: string | null; createdAt: string }[];
  source: { planUrl?: string | null; label?: string | null; complex?: string | null; note?: string; scaled?: number } | null;
  /** 방마다 미리 구운 360° 실사 */
  panos?: PanoRec[];
  updatedAt: string;
}
interface PanoRec {
  id: string;
  roomId: string;
  x: number;
  y: number;
  hash: string;
  url: string | null;
}

const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const n = (v: number) => v.toLocaleString('ko-KR');
const matLabel = (m: DesignMat) => [m.brand, m.name].filter(Boolean).join(' ');
/** 면마다 먼저 보여 줄 마감재 분류 */
const SURFACE_CATS: Record<DesignSurface | 'opening', string[]> = { floor: ['바닥', '타일'], wall: ['벽 · 도배', '타일'], ceiling: ['벽 · 도배', '조명'], opening: ['도어 · 창호'] };
const SWATCH = ['#ffffff', '#f2efe9', '#e8e2d6', '#d9d4cc', '#c49a6c', '#b98b5e', '#8b6a4a', '#5c4330', '#bdbab4', '#9f9b94', '#6b6f75', '#3f4449', '#dfe8e3', '#d8e2ec', '#efe2d9'];
/** 가구 마감 (몸통 색 + 무늬) */
const FURN_FINISHES: { label: string; color: string; pattern: DesignPattern }[] = [
  { label: '화이트', color: '#f4f2ee', pattern: 'plain' },
  { label: '웜그레이', color: '#d9d3c8', pattern: 'plain' },
  { label: '그레이', color: '#a3a29e', pattern: 'plain' },
  { label: '차콜', color: '#45484c', pattern: 'plain' },
  { label: '라이트 오크', color: '#cfae82', pattern: 'wood' },
  { label: '내추럴 오크', color: '#b48a5c', pattern: 'wood' },
  { label: '월넛', color: '#7a5537', pattern: 'wood' },
  { label: '세이지', color: '#b7c2b0', pattern: 'plain' },
];
const isRect = (r: DesignRoom) => r.pts.length === 4 && r.pts.every((p) => (p[0] === r.x || p[0] === r.x + r.w) && (p[1] === r.y || p[1] === r.y + r.d));

/** 3D 상담 스튜디오 편집 화면: 왼쪽 평면 · 3D, 오른쪽 고른 방 · 문 · 창 · 가구 속성, 아래 물량 · 캡처 */
export default function DesignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useMe();
  const canWrite = me?.access.studio === 'WRITE';
  const [v, setV] = useState<DesignView | null>(null);
  const [data, setData] = useState<DesignData | null>(null);
  const [name, setName] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [mode, setMode] = useState<'plan' | '3d'>('plan');
  /** 3D 보는 방식: 360° 실사(방 안 눈높이, 미리 구운 그림) · 아이소메트릭(위에서 비스듬히, 굽기 없이 바로) */
  const [look, setLook] = useState<'pano' | 'iso'>('pano');
  /** 위 라벨 바에서 열린 판 (한 번에 하나). 가구 판에서 고른 분류 */
  const [menu, setMenu] = useState<Menu | null>(null);
  const [furnGroup, setFurnGroup] = useState<DesignFurnitureGroup | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /** 열린 판의 왼쪽 자리 (누른 알약 아래) */
  const [dropX, setDropX] = useState(12);
  // 판 바깥을 누르거나 Esc 면 닫기
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) setMenu(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [menu]);
  /** 전체화면은 body 에 띄운다 (관리자 위 머리줄 · 메뉴보다 위) */
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setPortal(document.body);
    const o = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = o;
    };
  }, []);
  /** 방마다 구운 360° 실사 (서버에 저장된 것) */
  const [panos, setPanos] = useState<PanoRec[]>([]);
  /** 지금 굽는 중인 방 (이 화면 브라우저가 굽는다) */
  const [baking, setBaking] = useState<{ room: string; left: number; pct: number } | null>(null);
  // 끌고 있는 동안 · 휠 · 키를 누른 뒤 0.4초만 굽기를 쉬어 평면도 작업이 버벅이지 않게 (마우스를 그냥 움직이는 것으로는 안 쉰다 — 그러면 평면도에서 거의 안 구워졌다)
  const lastInput = useRef(0);
  const pressed = useRef(false);
  useEffect(() => {
    const on = () => (lastInput.current = performance.now());
    const down = () => ((pressed.current = true), on());
    const up = () => ((pressed.current = false), on());
    // 떼는 신호를 놓쳐도(오른쪽 클릭 메뉴 · 창 밖에서 떼기) 움직이는 순간 실제 버튼 상태로 바로잡는다 — 전에는 '누르는 중'이 남아 마무리에서 영원히 쉬었다
    const move = (e: PointerEvent) => {
      if (pressed.current && e.buttons === 0) pressed.current = false;
    };
    const reset = () => (pressed.current = false);
    const evs = ['wheel', 'keydown'] as const;
    for (const e of evs) window.addEventListener(e, on, { capture: true, passive: true });
    window.addEventListener('pointerdown', down, { capture: true, passive: true });
    window.addEventListener('pointerup', up, { capture: true, passive: true });
    window.addEventListener('pointercancel', up, { capture: true, passive: true });
    window.addEventListener('pointermove', move, { capture: true, passive: true });
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('pointermove', move, { capture: true });
      window.removeEventListener('blur', reset);
      for (const e of evs) window.removeEventListener(e, on, { capture: true });
      window.removeEventListener('pointerdown', down, { capture: true });
      window.removeEventListener('pointerup', up, { capture: true });
      window.removeEventListener('pointercancel', up, { capture: true });
    };
  }, []);
  const [mats, setMats] = useState<DesignMat[]>([]);
  const [pick, setPick] = useState<DesignSurface | 'opening' | null>(null);
  const [toEst, setToEst] = useState(false);
  const view3d = useRef<Design3DHandle>(null);

  const load = useCallback(() => {
    api<DesignView>(`designs/${id}`)
      .then((r) => {
        setV(r);
        setData(r.data);
        setName(r.name);
        setPanos(r.panos ?? []);
        setMats((m) => merge(m, r.materials));
        setDirty(false);
      })
      .catch((e: Error) => toast(e.message));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const change = (d: DesignData) => {
    setData(d);
    setDirty(true);
  };
  const save = useCallback(async () => {
    if (!data) return;
    setBusy('저장 중…');
    try {
      const r = await api<DesignView>(`designs/${id}`, { method: 'PUT', body: { name: name.trim() || v?.name, data } });
      setV(r);
      setData(r.data);
      setDirty(false);
      toast('저장했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, [data, id, name, v?.name]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        if (canWrite) void save();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [save, canWrite]);
  // 가구를 고른 채 R(한글 자판 ㄱ): 시계 방향 90°. 고른 것은 Backspace · Delete 로 지우기(방은 한 번 묻는다). 글자 칸에 쓰는 중이면 무시
  const removeRef = useRef<() => void>(() => {});
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!canWrite || !data || !sel || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        const r = data.rooms.find((x) => x.id === sel);
        if (r && !confirm(`'${r.name}' 방을 지울까요?`)) return;
        removeRef.current();
        return;
      }
      if (e.key !== 'r' && e.key !== 'R' && e.key !== 'ㄱ') return;
      if (!data.items.some((i) => i.id === sel)) return;
      e.preventDefault();
      setData({ ...data, items: data.items.map((i) => (i.id === sel ? rotateItem(i) : i)) });
      setDirty(true);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [data, sel, canWrite]);

  const photos = useMemo(() => Object.fromEntries(mats.map((m) => [m.id, m.photoUrl])), [mats]);
  // 3D 는 평면도를 볼 때도 숨겨서 띄워 둔다 (위치 부채꼴 · 360° 굽기). 실사 계산은 3D 를 볼 때만
  const show3d = true;
  // 로드뷰식 360° 자리 (큰 방은 2~3곳). 저장 이름(key)은 첫 자리 방 id, 그다음 방id#1 · #2
  const spots = useMemo(() => (data ? panoSpotList(data) : []), [data]);
  const roomHash = useMemo(() => new Map((data?.rooms ?? []).map((r) => [r.id, panoHash(data!, r)])), [data]);
  // 지금 시안과 맞는 360° 만 (방 · 그 방 가구 · 마감이 바뀐 방은 다시 굽는다)
  const fresh = useMemo(
    () =>
      spots.flatMap((sp) => {
        const h = roomHash.get(sp.roomId);
        const p = panos.find((q) => q.roomId === sp.key && q.hash === h && q.x === sp.x && q.y === sp.y);
        return p?.url ? [{ key: sp.key, roomId: sp.roomId, x: p.x, y: p.y, url: p.url }] : [];
      }),
    [spots, roomHash, panos],
  );
  const freshPanos = fresh;
  // 모든 자리가 지금 시안대로 구워져 있어야 3D 로 들어갈 수 있다 (다 구우면 바로 열린다)
  const allBaked = !!data && freshPanos.length >= spots.length;
  /** 전체 진행률 0~1 (다 구운 자리 + 지금 굽는 자리 진행) */
  const bakePct = spots.length ? Math.min(1, (freshPanos.length + (baking?.pct ?? 0)) / spots.length) : 0;
  // 굽는 중에 나가면 한 번 묻는다 (다시 들어오면 남은 방부터 이어서 굽는다)
  const bakingNow = !!baking;
  useEffect(() => {
    if (!bakingNow) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [bakingNow]);
  // 상담 중 바로 보여 줘야 해서 집 전체를 기다리지 않는다: 지금 서 있는 자리만 구워지면 3D 를 연다 (방 하나 15초 남짓).
  // 그다음은 서 있는 자리에서 가까운 자리(화살표로 갈 곳)부터 뒤에서 굽는다
  const [here, setHere] = useState<{ x: number; y: number } | null>(null);
  /** 지금 굽고 있는 자리 key */
  const curBake = useRef<string | null>(null);
  const hereSpot = here ? spots.find((sp) => Math.abs(sp.x - here.x) < 30 && Math.abs(sp.y - here.y) < 30) : undefined;
  const hereReady = !hereSpot || freshPanos.some((f) => f.key === hereSpot.key);
  /** 3D 가 진행률 화면으로 덮여 이 자리 굽기를 기다리는 중: 만질 게 없으니 굽기를 쉬지 않는다 */
  const waitBake = mode === '3d' && look === 'pano' && !allBaked && !hereReady;
  /** 서 있는 자리 굽기 진행 (덮개에 보여 준다) */
  const herePct = hereSpot && curBake.current === hereSpot.key ? (baking?.pct ?? 0) : 0;
  const blockedRef = useRef(false);
  blockedRef.current = waitBake;
  // 3D 는 늘 방 안 눈높이 · 실사로. 처음 열 때 고른 방(없으면 거실)으로 들어간다
  const has3d = show3d && !!data;
  useEffect(() => {
    if (!has3d) return;
    const t = setTimeout(() => {
      view3d.current?.view('walk', null);
    }, 0);
    return () => clearTimeout(t);
  }, [has3d]);
  // 움직일 때마다 실사를 다시 계산하지는 않는다 (버벅인다). 실사는 미리 구운 360° 자리에서만 보여 준다
  // 평면에서 방을 고르면 3D 도 그 방으로: 실사면 그 방 360° 자리, 아이소메트릭이면 그 방을 위에서(고르기를 풀면 집 전체)
  const selRoom = data?.rooms.some((r) => r.id === sel) ? sel : null;
  useEffect(() => {
    if (!show3d) return;
    if (look === 'iso') view3d.current?.view('iso', selRoom);
    else if (selRoom) view3d.current?.view('walk', selRoom);
  }, [selRoom, show3d, look]);
  // 360° 굽기: 화면에 들어오면 바로, 아직 없는(또는 바뀐) 방을 하나씩 굽고 올린다 — 방 하나가 아니라 집 전체.
  // 굽던 방은 그 방 그림이 바뀔 때(지문이 바뀔 때)만 다시 시작한다. 방을 고르거나 다른 방 가구를 옮겨도 하던 것은 그대로 이어 간다
  // (예전에는 고를 때마다 · 고칠 때마다 처음부터 다시 굽어서 평면도에 다녀오면 0% 로 돌아갔다)
  const editedAt = useRef(0);
  useEffect(() => {
    editedAt.current = Date.now();
  }, [data]);
  const bakeData = useRef(data);
  bakeData.current = data;
  const todo = spots.filter((sp) => !freshPanos.some((f) => f.key === sp.key));
  const livingId = data?.rooms.find((r) => r.kind === 'living')?.id;
  const hereTodo = hereSpot && todo.find((sp) => sp.key === hereSpot.key);
  const near = here ? [...todo].sort((a, b) => Math.hypot(a.x - here.x, a.y - here.y) - Math.hypot(b.x - here.x, b.y - here.y))[0] : undefined;
  // 서 있는 자리가 아직이면 그것부터 (굽던 것을 멈추고), 아니면 굽던 것 · 서 있는 곳에서 가까운 자리 · 고른 방 · 거실 순서
  const nextSpot = hereTodo ?? todo.find((sp) => sp.key === curBake.current) ?? near ?? todo.find((sp) => sp.roomId === selRoom) ?? todo.find((sp) => sp.roomId === livingId) ?? todo[0];
  // 자리 · 그 방 지문이 그대로면 다시 시작하지 않는다 (자리 좌표도 넣는다: 가구를 옮겨 자리가 바뀌면 다시)
  const nextKey = canWrite && data && show3d && nextSpot ? `${nextSpot.key}|${nextSpot.x},${nextSpot.y}|${roomHash.get(nextSpot.roomId)}` : '';
  const todoN = todo.length;
  /** 실패하면 잠시 뒤 다시 (서버가 재시작 중이거나 인터넷이 잠깐 끊긴 경우 — 전에는 한 번 실패하면 렌더링이 아예 멈췄다) */
  const [bakeRetry, setBakeRetry] = useState(0);
  const bakeFails = useRef(0);
  useEffect(() => {
    if (!nextKey) {
      curBake.current = null;
      setBaking(null);
      return;
    }
    const spotKey = nextKey.slice(0, nextKey.indexOf('|'));
    const ac = new AbortController();
    let retryT: ReturnType<typeof setTimeout> | undefined;
    // 방금 고쳤으면 2.5초 쉬었다가 (계속 고치는 중일 수 있어서), 아니면 바로
    const since = Date.now() - editedAt.current;
    const wait = since < 2500 ? 2500 - since : 0;
    const t = setTimeout(async () => {
      const d = bakeData.current;
      const sp = d ? panoSpotList(d).find((q) => q.key === spotKey) : undefined;
      const room = sp && d?.rooms.find((r) => r.id === sp.roomId);
      if (!d || !sp || !room) return;
      const roomId = room.id;
      curBake.current = spotKey;
      const hash = panoHash(d, room);
      let last = -1;
      setBaking({ room: room.name, left: todoN, pct: 0 });
      /** 어느 단계에서 실패했는지 알림에 같이 보여 준다 (굽기 · 파일 올리기 · 저장) */
      let stage = '굽기';
      let pauseAt = 0;
      try {
        const res = await view3d.current!.bake(roomId, {
          signal: ac.signal,
          paused: () => {
            const now = performance.now();
            const p = !blockedRef.current && (pressed.current || now - lastInput.current < 400);
            if (!p) return (pauseAt = 0), false;
            // 3초 넘게 쉬면 한 번은 지나가게 (계속 만지고 있어도 조금씩은 진행, 멈춰 서 있지 않게)
            if (!pauseAt) pauseAt = now;
            if (now - pauseAt > 3000) return (pauseAt = 0), false;
            return true;
          },
          onProgress: (pct) => {
            const k = Math.floor(pct * 50);
            if (k !== last) (last = k), setBaking({ room: pct >= 1 ? `${room.name} 마무리 중` : room.name, left: todoN, pct });
          },
        }, { x: sp.x, y: sp.y });
        setBaking({ room: `${room.name} 올리는 중`, left: todoN, pct: 1 });
        // 다 구운 그림은 아까우니 올리기는 몇 번 더 해 본다 (2 · 4 · 8초 뒤)
        const rec = await again(ac.signal, async () => {
          stage = '파일 올리기';
          const fileId = await uploadDesignPano(res.blob);
          stage = '저장';
          return api<PanoRec>(`designs/${id}/panos`, { body: { fileId, roomId: spotKey, x: res.x, y: res.y, hash } });
        });
        curBake.current = null;
        bakeFails.current = 0;
        setPanos((ps) => [...ps.filter((p) => p.roomId !== spotKey), rec]);
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        bakeFails.current += 1;
        const st = (e as { status?: number }).status;
        const raw = (e as Error).message;
        const msg = `${stage}${st ? ` ${st}` : ''}: ${raw === 'Failed to fetch' ? '연결이 끊겼어요(Failed to fetch)' : raw}`;
        // 같은 방을 15초 뒤 다시. 처음 실패는 바로 알리고(원인 확인용), 그 뒤로는 3번마다
        if (bakeFails.current === 1 || bakeFails.current % 3 === 0) toast(`360° 실사 ${room.name} 실패 — ${msg}. 15초 뒤 다시 해 볼게요.`);
        console.warn('360° 굽기 실패', stage, st, e);
        setBaking({ room: `${room.name} 다시 시도 대기`, left: todoN, pct: 0 });
        retryT = setTimeout(() => setBakeRetry((n) => n + 1), 15000);
      }
    }, wait);
    return () => {
      clearTimeout(t);
      clearTimeout(retryT);
      ac.abort();
    };
    // nextKey 가 그대로면(같은 방 · 같은 그림) 다시 시작하지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextKey, id, bakeRetry]);
  if (!v || !data) {
    return (
      <Card>
        <Empty>불러오는 중…</Empty>
      </Card>
    );
  }
  const room = data.rooms.find((r) => r.id === sel) ?? null;
  const item = data.items.find((i) => i.id === sel) ?? null;
  const opening = data.openings.find((o) => o.id === sel) ?? null;
  const q = designQty(data);
  const setRoom = (patch: Partial<DesignRoom>) => room && change({ ...data, rooms: data.rooms.map((r) => (r.id === room.id ? { ...r, ...patch, ...(patch.pts ? bbox(patch.pts) : {}) } : r)) });
  const setItem = (patch: Partial<(typeof data.items)[number]>) => item && change({ ...data, items: data.items.map((i) => (i.id === item.id ? { ...i, ...patch } : i)) });
  const setOpening = (patch: Partial<DesignOpening>) => opening && change({ ...data, openings: data.openings.map((o) => (o.id === opening.id ? { ...o, ...patch } : o)) });

  const addRoom = () => {
    if (data.rooms.length >= DESIGN_MAX_ROOMS) return toast(`방은 ${DESIGN_MAX_ROOMS}개까지예요.`);
    const x1 = data.rooms.length ? Math.max(...data.rooms.map((r) => r.x + r.w)) : 0;
    const y0 = data.rooms.length ? Math.min(...data.rooms.map((r) => r.y)) : 0;
    const pts = rectPts(x1 + 500, Math.max(0, y0), 3000, 3000);
    const kind: DesignRoomKind = 'bed';
    const r: DesignRoom = { id: uid('r'), name: `방${data.rooms.length + 1}`, kind, pts, ...bbox(pts), h: DESIGN_DEFAULT_H, floor: defaultFinish(kind, 'floor'), wall: defaultFinish(kind, 'wall'), ceiling: defaultFinish(kind, 'ceiling') };
    change({ ...data, rooms: [...data.rooms, r] });
    setSel(r.id);
  };
  const addItem = (kind: DesignFurnitureKind) => {
    if (data.items.length >= DESIGN_MAX_ITEMS) return toast(`가구는 ${DESIGN_MAX_ITEMS}개까지예요.`);
    const f = DESIGN_FURNITURE[kind];
    // 고른 방(가구를 골랐으면 그 가구가 있는 방, 없으면 거실) 가운데에 놓고, 벽에 붙는 가구는 가장 가까운 벽에 등을 댄다
    const near = item ? data.rooms.find((r) => r.x <= item.x && item.x <= r.x + r.w && r.y <= item.y && item.y <= r.y + r.d) : null;
    const host = room ?? near ?? data.rooms.find((r) => r.kind === 'living') ?? data.rooms[0];
    const x = host ? host.x + Math.round((host.w - f.w) / 2 / 10) * 10 : 0;
    const y = host ? host.y + Math.round((host.d - f.d) / 2 / 10) * 10 : 0;
    let it: DesignItem = { id: uid('f'), kind, x, y, w: f.w, d: f.d, h: f.h, rot: 0, flip: false, color: f.color, pattern: 'plain' };
    if (f.wall && host) it = fitToWall(it, [host]);
    change({ ...data, items: [...data.items, it] });
    setSel(it.id);
  };
  const resizeItem3d = (next: DesignItem) => change({ ...data, items: data.items.map((i) => (i.id === next.id ? next : i)) });
  const sizeItem = (k: 'w' | 'd' | 'h', v: number) => {
    if (!item) return;
    if (k === 'h') setItem({ h: Math.min(4000, Math.max(50, Math.round(v / 10) * 10)) });
    else setItem(setItemSize(item, k, v));
  };
  const moveItem = (iid: string, x: number, y: number) => change({ ...data, items: data.items.map((i) => (i.id === iid ? { ...i, x, y } : i)) });
  const copyItem = () => {
    if (!item) return;
    if (data.items.length >= DESIGN_MAX_ITEMS) return toast(`가구는 ${DESIGN_MAX_ITEMS}개까지예요.`);
    // 옆으로 나란히 (돌린 방향의 폭만큼)
    const { fw, fd } = itemFoot(item);
    const side = item.rot === 90 || item.rot === 270;
    const it = snapItem({ ...item, id: uid('f'), x: side ? item.x : item.x + fw, y: side ? item.y + fd : item.y }, data.rooms);
    change({ ...data, items: [...data.items, it] });
    setSel(it.id);
  };
  const addOpening = (kind: DesignOpeningKind) => {
    if (!room) return;
    if (data.openings.length >= DESIGN_MAX_OPENINGS) return toast(`문 · 창은 ${DESIGN_MAX_OPENINGS}개까지예요.`);
    const [x, y] = longestEdgeMid(room);
    const k = DESIGN_OPENINGS[kind];
    const o: DesignOpening = { id: uid('o'), kind, x, y, w: k.w, h: k.h, sill: k.sill, materialId: null };
    change({ ...data, openings: [...data.openings, o] });
    setSel(o.id);
    toast(`${k.label}을 가장 긴 벽에 놓았어요. 평면에서 끌어 옮겨요.`);
  };
  const remove = () => {
    if (room) change({ ...data, rooms: data.rooms.filter((r) => r.id !== room.id) });
    if (item) change({ ...data, items: data.items.filter((i) => i.id !== item.id) });
    if (opening) change({ ...data, openings: data.openings.filter((o) => o.id !== opening.id) });
    setSel(null);
  };
  removeRef.current = remove;
  const share = async (on: boolean) => {
    try {
      const r = await api<DesignView>(`designs/${id}`, { method: 'PUT', body: { shared: on } });
      setV({ ...v, shared: r.shared });
      toast(on ? '손님 견적 링크에 이 시안 캡처를 보여 줘요.' : '견적 링크에서 뺐어요.');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const delShot = async (sid: string) => {
    if (!confirm('이 캡처를 지울까요?')) return;
    try {
      const r = await api<DesignView>(`designs/${id}/shots/${sid}`, { method: 'DELETE' });
      setV({ ...v, shots: r.shots });
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const rq = room ? roomQty(room, data.openings) : null;
  const navRow = (key: string, label: string, sub: string | undefined, onClick: () => void) => (
    <button key={key} className="row studio-nav" onClick={onClick}>
      <span className="sm grow" style={{ fontWeight: 600 }}>
        {label}
      </span>
      {sub && <span className="xs mut">{sub}</span>}
      <span className="mut">›</span>
    </button>
  );
  /** 라벨 바 알약 (누르면 아래로 판이 열리고, 다시 누르면 닫힘) */
  const pills: [Menu, string, string][] = [
    ...(canWrite ? ([['furn', '가구 · 가전', `${data.items.length}`], ['build', '방 · 문 · 창', `${data.rooms.length}·${q.doors}·${q.windows}`]] as [Menu, string, string][]) : []),
    ['rooms', '방 목록', `${data.rooms.length}`],
    ['qty', '물량', `${q.innerM2}㎡`],
    ['shots', '캡처', `${v.shots.length}/${DESIGN_MAX_SHOTS}`],
    ['help', '사용법', ''],
  ];
  const top = menu;
  const sidebar = (
    <div className="col" style={{ gap: 0, minHeight: 0 }}>
      {top === 'furn' && furnGroup && (
        <div className="row" style={{ gap: 6, padding: '8px 10px', borderBottom: '1px solid var(--line)' }}>
          <button className="btn sm ghost" onClick={() => setFurnGroup(null)}>
            ‹ 분류
          </button>
          <b className="sm grow">{furnGroup}</b>
        </div>
      )}
      <div className="col" style={{ gap: 0 }}>
        {top === 'source' && v.source && (
            <div className="note xs" style={{ margin: 12 }}>
              {v.source.label ?? v.source.complex ?? '평면도'}에서 Claude 가 읽어 만든 시안이에요{v.source.scaled && v.source.scaled !== 1 ? ` (전용면적에 맞춰 ${v.source.scaled}배)` : ''}. 치수는 실측으로 확인해 주세요.
              {v.source.note ? ` 읽은 메모: ${v.source.note}` : ''}{' '}
              {v.source.planUrl && (
                <a href={v.source.planUrl} target="_blank" rel="noreferrer">
                  원본 평면도
                </a>
              )}
            </div>
        )}
        {top === 'help' && (
              <div className="xs mut" style={{ padding: 14, lineHeight: 1.6 }}>
                평면: 방을 누르면 파랗게 골라져요. 벽을 끌면 방 크기가, 고른 방의 파란 꼭짓점을 끌면 모양이 바뀌어요(직각 모서리는 직각 유지). 변 가운데 &lsquo;+&rsquo;를 끌면 꼭짓점이 늘고, 꼭짓점을 두 번 누르면 지워져요. 문 · 창은 끌면 가까운 벽에 붙고, 고른 문 · 창의 양 끝 점을 끌면 폭이 바뀌고, 문을 두 번 누르면 열리는 쪽이 바뀌어요. 고른 것은 Backspace · Delete 로 지워요. 위 판은 바깥을 누르거나 Esc 로 닫혀요.
              </div>
        )}
        {top === 'furn' && !furnGroup && (
          <>
            {DESIGN_FURNITURE_GROUPS.map((g) => navRow(g, g, `${DESIGN_FURNITURE_KEYS.filter((k) => DESIGN_FURNITURE[k].group === g).length}종`, () => setFurnGroup(g)))}
            <div className="xs mut" style={{ padding: 12 }}>
              가구는 고른 방(없으면 거실)에 놓이고, 장 · 침대 · 소파처럼 벽에 대는 가구는 가장 가까운 벽에 붙어요.
            </div>
          </>
        )}
        {top === 'furn' && furnGroup && <FurnitureGrid group={furnGroup} onAdd={addItem} />}
        {top === 'build' && (
          <div className="col" style={{ gap: 8, padding: 12 }}>
            <button className="btn sm" onClick={addRoom}>
              + 방 더하기
            </button>
            <button
              className="btn sm ghost"
              title="방이 맞닿은 벽에 문, 발코니 쪽 큰 창, 바깥 벽 창을 다시 놓아요"
              onClick={() => confirm('문 · 창을 모두 지우고 방 배치에 맞춰 다시 놓을까요? (고른 문 · 창 제품도 지워져요)') && change({ ...data, openings: autoOpenings(data.rooms) })}
            >
              문 · 창 다시 놓기
            </button>
            {room ? (
              <>
                <span className="xs mut">{room.name}에 더하기</span>
                <div className="row wrap" style={{ gap: 4 }}>
                  {DESIGN_OPENING_KEYS.map((k) => (
                    <button key={k} className="btn xs ghost" onClick={() => addOpening(k)}>
                      + {DESIGN_OPENINGS[k].label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="xs mut">문 · 창은 평면에서 방을 고른 뒤 여기서 더해요.</div>
            )}
          </div>
        )}
        {top === 'rooms' && (
          <div className="col" style={{ gap: 0, padding: '4px 12px' }}>
            {data.rooms.map((r) => (
              <button key={r.id} className="row" onClick={() => setSel(r.id)} style={{ gap: 8, background: sel === r.id ? 'var(--bg2)' : 'none', border: 0, borderRadius: 8, padding: '8px 6px', textAlign: 'left', cursor: 'pointer', color: 'inherit' }}>
                <span style={{ width: 12, height: 12, borderRadius: 3, background: r.floor.color }} />
                <span className="sm grow">{r.name}</span>
                <span className="xs mut">{roomQty(r).floorM2}㎡</span>
              </button>
            ))}
            {!data.rooms.length && <div className="sm mut">&lsquo;방 · 문 · 창&rsquo;에서 방을 더해 시작해요.</div>}
          </div>
        )}
        {top === 'qty' && (
          <div style={{ padding: 12 }}>
            <div className="xs mut" style={{ marginBottom: 6 }}>
              벽은 문 · 창 면적을 뺀 값
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="tbl sm" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>공간</th>
                    <th style={{ textAlign: 'right' }}>바닥 ㎡</th>
                    <th style={{ textAlign: 'right' }}>평</th>
                    <th style={{ textAlign: 'right' }}>벽 ㎡</th>
                    <th style={{ textAlign: 'right' }}>둘레 m</th>
                    <th style={{ textAlign: 'right' }}>문 · 창</th>
                    <th style={{ textAlign: 'left' }}>마감</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rooms.map((r) => {
                    const x = roomQty(r, data.openings);
                    return (
                      <tr key={r.id} onClick={() => setSel(r.id)} style={{ cursor: 'pointer', background: sel === r.id ? 'var(--hover, #f3f4f6)' : undefined }}>
                        <td>{r.name}</td>
                        <td style={{ textAlign: 'right' }}>{x.floorM2}</td>
                        <td style={{ textAlign: 'right' }}>{x.pyeong}</td>
                        <td style={{ textAlign: 'right' }}>{x.wallM2}</td>
                        <td style={{ textAlign: 'right' }}>{x.perimeterM}</td>
                        <td style={{ textAlign: 'right' }}>
                          {x.doors} · {x.windows}
                        </td>
                        <td className="xs mut">
                          {DESIGN_SURFACE_KEYS.map((s) => {
                            const m = mats.find((y) => y.id === r[s].materialId);
                            return `${DESIGN_SURFACES[s]} ${m ? matLabel(m) : DESIGN_PATTERNS[r[s].pattern].label}`;
                          }).join(' · ')}
                        </td>
                      </tr>
                    );
                  })}
                  <tr style={{ fontWeight: 700 }}>
                    <td>합계</td>
                    <td style={{ textAlign: 'right' }}>{q.floorM2}</td>
                    <td style={{ textAlign: 'right' }}>{Math.round((q.floorM2 / 3.3058) * 100) / 100}</td>
                    <td style={{ textAlign: 'right' }}>{q.wallM2}</td>
                    <td style={{ textAlign: 'right' }}>{q.perimeterM}</td>
                    <td style={{ textAlign: 'right' }}>
                      {q.doors} · {q.windows}
                    </td>
                    <td className="xs mut">발코니 빼고 {q.innerM2}㎡</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
        {top === 'shots' && (
          <div style={{ padding: 8 }}>
          <Card
            title={`캡처 ${v.shots.length}/${DESIGN_MAX_SHOTS}`}
            right={
              canWrite ? (
                <div className="row" style={{ gap: 8 }}>
                  <label className="row sm" style={{ gap: 6, width: 'auto', margin: 0 }}>
                    <input type="checkbox" checked={v.shared} onChange={(e) => share(e.target.checked)} style={{ width: 'auto' }} />
                    손님 견적 링크에 보이기
                  </label>
                </div>
              ) : undefined
            }
          >
            {v.shots.length === 0 ? (
              <div className="sm mut">3D 화면을 보기 좋게 돌린 뒤 &lsquo;3D 캡처&rsquo;를 누르면 여기에 모여요. 손님 견적 링크에 &lsquo;3D 시안&rsquo;으로 보여 줄 수 있어요.</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 8 }}>
                {v.shots.map((s) => (
                  <div key={s.id} className="col" style={{ gap: 4 }}>
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={s.url} alt={s.caption ?? '3D 캡처'} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }} />
                      </a>
                    ) : (
                      <div className="xs mut">사진을 못 불러왔어요</div>
                    )}
                    <div className="row" style={{ gap: 4 }}>
                      {s.kind === 'render' && <span className="tag">AI</span>}
                      <span className="xs mut grow">{s.caption ?? ''}</span>
                      {canWrite && (
                        <button className="btn xs ghost" onClick={() => delShot(s.id)}>
                          지우기
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          </div>
        )}
      </div>
    </div>
  );

  const tree = (
    <div className="studio-full">
      <div className="row studio-top" style={{ gap: 8 }}>
        <input value={name} disabled={!canWrite} onChange={(e) => (setName(e.target.value), setDirty(true))} style={{ maxWidth: 200, fontWeight: 700 }} aria-label="시안 이름" />
        <span className="grow" />
        <div className="seg">
          {(
            [
              ['plan', '평면도'],
              ['3d', '3D'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              className={mode === k ? 'on' : ''}
              onClick={() => setMode(k)}
              style={{ minWidth: 64 }}
            >
              {l}
            </button>
          ))}
        </div>
        {data.rooms.length > 0 && (
          <span
            className="sm"
            title="360° 실사를 이 화면에서 미리 구워 둬요(한 자리 15초 남짓). 3D 에서 서 있는 자리를 먼저, 그다음 가까운 자리부터 구워서 집 전체를 기다리지 않고 바로 들어가 볼 수 있어요. 평면도를 만지는 동안은 잠깐 쉬고, 고친 방만 다시 구워요"
            style={{ marginLeft: 8, padding: '5px 12px', borderRadius: 999, border: '1px solid var(--line)', background: allBaked ? 'transparent' : '#eff6ff', color: allBaked ? 'var(--muted)' : '#1d4ed8', fontWeight: 600, whiteSpace: 'nowrap' }}
          >
            {allBaked
              ? `실사 렌더링 완료`
              : !canWrite
                ? `실사 렌더링 ${Math.round(bakePct * 100)}%`
                : `실사 렌더링 중 ${Math.round(bakePct * 100)}%`}
          </span>
        )}
        <span className="grow" />
        {canWrite && (
          <>
            <button className="btn sm" disabled={!!busy} onClick={() => (dirty ? toast('먼저 저장해 주세요.') : setToEst(true))}>
              견적에 넣기
            </button>
            <button className={`btn sm ${dirty ? 'acc' : 'ghost'}`} disabled={!!busy || !dirty} onClick={save}>
              {busy ?? (dirty ? '저장' : '저장됨')}
            </button>
          </>
        )}
        <Link
          className="btn sm"
          href={`/lead?open=${v.lead.id}&tab=3d`}
          style={{ textDecoration: 'none' }}
          title={`${v.lead.name}님 화면으로 나가요`}
          onClick={(e) => {
            const why = [dirty && '저장하지 않은 변경이 있어요.', baking && '실사 렌더링 중이에요. 나가면 멈추고, 다시 들어오면 남은 방부터 이어서 구워요.'].filter(Boolean).join('\n');
            if (why && !confirm(`${why}\n그래도 나갈까요?`)) e.preventDefault();
          }}
        >
          나가기
        </Link>
      </div>
      {/* 라벨 바: 알약을 누르면 아래로 판이 떠서 열린다 (평면도 · 3D 크기는 그대로) */}
      <div ref={barRef} className="row studio-bar">
        {pills.map(([k, l, n]) => (
          <button key={k} type="button" className={`studio-pill${menu === k ? ' on' : ''}`} onClick={(e) => (setDropX(e.currentTarget.offsetLeft), setMenu((x) => (x === k ? null : k)))}>
            {l}
            {n && <span className="studio-pill-n">{n}</span>}
            <span className="studio-pill-c">▾</span>
          </button>
        ))}
        <span className="grow" />
        {v.source && (
          <button type="button" className={`studio-pill${menu === 'source' ? ' on' : ''}`} title="Claude 가 평면도를 읽어 만든 시안" onClick={() => setMenu((x) => (x === 'source' ? null : 'source'))}>
            ⓘ 평면도에서 만든 시안
          </button>
        )}
        {menu && (
          <div className="studio-drop" style={menu === 'source' ? { right: 12, width: 360 } : { left: dropX, width: menu === 'qty' ? 560 : menu === 'shots' ? 420 : 340 }}>
            {sidebar}
          </div>
        )}
      </div>
      <div className="row" style={{ flex: 1, minHeight: 0, gap: 0, alignItems: 'stretch' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
          {/* 평면도 · 3D 는 둘 다 띄워 두고 보이는 것만 바꾼다 (3D 위치 · 360° 굽기가 이어지게, 평면도엔 3D 위치 부채꼴) */}
          <div className="studio-pane" style={{ visibility: mode === 'plan' ? 'visible' : 'hidden', zIndex: mode === 'plan' ? 1 : 0 }}>
            <DesignPlan data={data} selected={sel} onSelect={setSel} onChange={change} readOnly={!canWrite} height="100%" />
          </div>
          <div className="studio-pane" style={{ visibility: mode === '3d' ? 'visible' : 'hidden', zIndex: mode === '3d' ? 1 : 0 }}>
            <div style={{ position: 'relative', height: '100%' }}>
              <Design3D ref={view3d} data={data} photos={photos} selected={sel} lowWalls={false} panos={freshPanos} onStand={setHere} onPick={setSel} onItemMove={canWrite ? moveItem : undefined} onItemResize={canWrite ? resizeItem3d : undefined} height="100%" />
              {waitBake && (
                <div className="col" style={{ position: 'absolute', inset: 0, zIndex: 5, alignItems: 'center', justifyContent: 'center', gap: 14, background: 'rgba(17, 24, 39, 0.82)', color: '#fff', textAlign: 'center', padding: 24 }}>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>이 자리 실사 렌더링 중 {Math.round(herePct * 100)}%</div>
                  <div style={{ width: 'min(420px, 80%)', height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.2)' }}>
                    <div style={{ width: `${Math.round(herePct * 100)}%`, height: '100%', borderRadius: 4, background: '#60a5fa', transition: 'width .4s' }} />
                  </div>
                  <div className="xs" style={{ opacity: 0.7, lineHeight: 1.6 }}>
                    {canWrite ? (
                      <>
                        한 자리에 15초 남짓 걸려요. 다 되면 바로 둘러볼 수 있어요.
                        <br />
                        둘러보는 동안 화살표로 갈 수 있는 옆 자리부터 이어서 렌더링해요.
                      </>
                    ) : (
                      '편집 권한이 있는 사람이 이 시안을 열면 렌더링돼요.'
                    )}
                  </div>
                  <button className="btn sm" onClick={() => setMode('plan')}>
                    평면도 보면서 기다리기
                  </button>
                </div>
              )}
              {data.rooms.length > 0 && (
                <div className="row" style={{ position: 'absolute', left: 10, top: 10, zIndex: 6, gap: 8, alignItems: 'center' }}>
                  <div className="seg" style={{ background: 'rgba(255,255,255,.94)' }}>
                    {(
                      [
                        ['pano', '360° 실사'],
                        ['iso', '아이소메트릭'],
                      ] as const
                    ).map(([k, l]) => (
                      <button
                        key={k}
                        className={look === k ? 'on' : ''}
                        title={k === 'iso' ? '위에서 비스듬히 (고른 방, 없으면 집 전체). 끌면 돌리기 · 휠 확대' : '방 안 눈높이로 미리 구운 360° 실사'}
                        onClick={() => {
                          setLook(k);
                          if (k === 'pano') view3d.current?.view('walk', selRoom);
                        }}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  {look === 'pano' && (
                    <div className="xs" title="파란 원은 방마다 360° 실사 자리: 누르면 그 자리로 가서 바로 사진처럼 보여요. 그 밖의 곳은 일반 3D 로 보여요. 평면에서 방을 고르면 그 방으로 들어가요" style={{ padding: '5px 10px', borderRadius: 999, background: 'rgba(17, 24, 39, 0.66)', color: '#fff' }}>
                      {`360° 실사 ${freshPanos.length}/${spots.length}곳 준비됨`}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        {/* 오른쪽 상세 칸은 늘 자리를 지킨다 (골랐다 풀 때마다 평면도 폭 · 위치가 바뀌지 않게) */}
        {(
          <aside className={`col studio-props${room || opening || item ? '' : ' empty'}`}>
          {room && rq ? (
            <div className="pp">
              <div className="pp-head">
                <span className="pp-kind">방</span>
                <button className="pp-x" title="고르기 풀기" onClick={() => setSel(null)}>✕</button>
              </div>
              <div className="pp-sec">
                <div className="pp-t">이름</div>
                <input value={room.name} disabled={!canWrite} maxLength={20} onChange={(e) => setRoom({ name: e.target.value })} aria-label="방 이름" />
                <div className="pp-t">종류</div>
                {/* 드롭다운 대신 한눈에 보이는 라벨 — 누르면 바로 바뀐다 */}
                <div className="pp-chips">
                  {DESIGN_ROOM_KIND_KEYS.map((k) => (
                    <button
                      key={k}
                      className={`pp-chip${room.kind === k ? ' on' : ''}`}
                      disabled={!canWrite}
                      onClick={() => room.kind !== k && setRoom({ kind: k, floor: room.floor.materialId ? room.floor : defaultFinish(k, 'floor'), wall: room.wall.materialId ? room.wall : defaultFinish(k, 'wall') })}
                    >
                      {DESIGN_ROOM_KINDS[k].label}
                    </button>
                  ))}
                </div>
                {mode === 'plan' && (
                  <button
                    className="pb pri wide"
                    title="3D 를 이 방 360° 자리에서 시작해요. 그 자리가 아직이면 먼저 렌더링해서(15초 남짓) 바로 보여요"
                    onClick={() => {
                      setLook('pano');
                      setMode('3d');
                      view3d.current?.view('walk', room.id);
                    }}
                  >
                    이 방 3D 로 보기
                  </button>
                )}
                {mode === 'plan' && (
                  <button
                    className="pb wide"
                    title="이 방을 위에서 비스듬히 내려다봐요(1.2m 위는 잘라 방 안이 보이게). 실사 렌더링을 기다리지 않고 바로 보여요"
                    onClick={() => {
                      setLook('iso');
                      setMode('3d');
                      view3d.current?.view('iso', room.id);
                    }}
                  >
                    아이소메트릭으로 보기
                  </button>
                )}
              </div>
              <div className="pp-sec">
                <div className="pp-t">크기</div>
                <div className="row" style={{ gap: 6 }}>
                  {isRect(room) && (
                    <>
                      <MmInput label="가로" value={room.w} disabled={!canWrite} min={300} max={30000} onChange={(x) => setRoom({ pts: rectPts(room.x, room.y, x, room.d) })} />
                      <MmInput label="세로" value={room.d} disabled={!canWrite} min={300} max={30000} onChange={(x) => setRoom({ pts: rectPts(room.x, room.y, room.w, x) })} />
                    </>
                  )}
                  <MmInput label="천장 높이" value={room.h} disabled={!canWrite} min={1800} max={6000} onChange={(x) => setRoom({ h: x })} />
                </div>
                <div className="xs mut">
                  바닥 {rq.floorM2}㎡ ({rq.pyeong}평) · 벽 {rq.wallM2}㎡ · 둘레 {rq.perimeterM}m
                </div>
              </div>
              {canWrite && (
                <div className="pp-sec">
                  <div className="pp-t">모양</div>
                  {/* 누르면 그 모양이 된다 (방 바깥 네모 크기는 그대로). 그림 = 바뀐 뒤 모양 */}
                  <div className="pp-grid c5">
                    {(['rect', 'tl', 'tr', 'bl', 'br'] as const).map((c) => {
                      const box = { x: room.x, y: room.y, w: room.w, d: room.d };
                      const pts = c === 'rect' ? rectPts(box.x, box.y, box.w, box.d) : lShape(box, c);
                      const on = JSON.stringify(pts) === JSON.stringify(room.pts);
                      const ic = (c === 'rect' ? rectPts(0, 0, 24, 24) : lShape({ x: 0, y: 0, w: 2400, d: 2400 }, c).map(([px, py]) => [px / 100, py / 100])).map((q) => q.join(',')).join(' ');
                      return (
                        <button key={c} className={`pb tile${on ? ' on' : ''}`} title={c === 'rect' ? '네모 방' : 'ㄱ자 방'} onClick={() => !on && setRoom({ pts })}>
                          <svg width="26" height="26" viewBox="-2 -2 28 28">
                            <polygon points={ic} fill={on ? '#bfdbfe' : '#e5e7eb'} stroke={on ? '#2563eb' : '#6b7280'} strokeWidth="2" strokeLinejoin="round" />
                          </svg>
                        </button>
                      );
                    })}
                  </div>
                  <div className="xs mut">누르면 그 모양으로 바뀌어요. 꼭짓점은 평면에서 끌어 옮겨요.</div>
                </div>
              )}
              <div className="pp-sec">
                <div className="pp-t">마감</div>
                {DESIGN_SURFACE_KEYS.map((s) => (
                  <FinishRow key={s} label={DESIGN_SURFACES[s]} f={room[s]} mats={mats} disabled={!canWrite} onClick={() => setPick(s)} />
                ))}
              </div>
              {canWrite && (
                <div className="pp-sec">
                  <div className="pp-t">문 · 창 더하기</div>
                  <div className="pp-grid c2">
                    {DESIGN_OPENING_KEYS.map((k) => (
                      <button key={k} className="pb" onClick={() => addOpening(k)}>
                        <span className="pb-plus">+</span>
                        {DESIGN_OPENINGS[k].label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {canWrite && (
                <div className="pp-sec">
                  <button className="pb dan wide" onClick={() => confirm(`'${room.name}' 방을 지울까요?`) && remove()}>
                    이 방 지우기
                  </button>
                </div>
              )}
            </div>
          ) : opening ? (
            <div className="pp">
              <div className="pp-head">
                <span className="pp-kind">{DESIGN_OPENINGS[opening.kind].label}</span>
                <button className="pp-x" title="고르기 풀기" onClick={() => setSel(null)}>✕</button>
              </div>
              <div className="pp-sec">
                <div className="pp-t">종류</div>
                <div className="pp-grid c2">
                  {DESIGN_OPENING_KEYS.map((k) => (
                    <button
                      key={k}
                      className={`pb${opening.kind === k ? ' on' : ''}`}
                      disabled={!canWrite}
                      onClick={() => {
                        // 종류를 바꾸면 그 종류의 기본 크기로 (문 → 폴딩 도어면 폭 2.4m 등)
                        if (k === opening.kind) return;
                        const d = DESIGN_OPENINGS[k];
                        setOpening({ kind: k, w: d.w, h: d.h, sill: d.sill });
                      }}
                    >
                      {DESIGN_OPENINGS[k].label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pp-sec">
                <div className="pp-t">크기</div>
                <div className="row" style={{ gap: 6 }}>
                  <MmInput label="폭" value={opening.w} disabled={!canWrite} min={300} max={8000} onChange={(x) => setOpening({ w: x })} />
                  <MmInput label="높이" value={opening.h} disabled={!canWrite} min={300} max={3000} onChange={(x) => setOpening({ h: x })} />
                  <MmInput label="바닥에서" value={opening.sill} disabled={!canWrite} min={0} max={2000} onChange={(x) => setOpening({ sill: x })} />
                </div>
              </div>
              {isDoorKind(opening.kind) && (
                <div className="pp-sec">
                  <div className="pp-t">여는 방향</div>
                  <div className="pp-grid c2">
                    <button className="pb" disabled={!canWrite} onClick={() => setOpening({ swing: !opening.swing })}>
                      <span className="pb-ic">⇅</span>
                      {opening.kind === 'sliding' ? '붙는 면 안 ↔ 밖' : '열리는 쪽 안 ↔ 밖'}
                    </button>
                    {opening.kind !== 'double' && (
                      <button className="pb" disabled={!canWrite} onClick={() => setOpening({ hinge: !opening.hinge })}>
                        <span className="pb-ic">⇄</span>
                        {opening.kind === 'sliding' ? '여는 쪽 좌 ↔ 우' : opening.kind === 'folding' ? '접히는 끝 좌 ↔ 우' : '경첩 좌 ↔ 우'}
                      </button>
                    )}
                  </div>
                </div>
              )}
              <div className="pp-sec">
                <div className="pp-t">제품</div>
                <FinishRow
                  label="제품 고르기"
                  f={{ materialId: opening.materialId, color: '#ffffff', pattern: 'plain', tile: 600 }}
                  mats={mats}
                  empty="고르면 견적에 개수로 들어가요"
                  disabled={!canWrite}
                  onClick={() => setPick('opening')}
                />
                <div className="xs mut">평면에서 끌면 가까운 벽에 붙고, 양 끝 점을 끌면 폭이 바뀌어요.</div>
              </div>
              {canWrite && (
                <div className="pp-sec">
                  <button className="pb dan wide" onClick={remove}>
                    이 {DESIGN_OPENINGS[opening.kind].label} 지우기
                  </button>
                </div>
              )}
            </div>
          ) : item ? (
            <div className="pp">
              <div className="pp-head">
                <span className="pp-kind">{DESIGN_FURNITURE[item.kind].label}</span>
                <button className="pp-x" title="고르기 풀기" onClick={() => setSel(null)}>✕</button>
              </div>
              <div className="pp-sec">
                <div className="pp-t">크기</div>
                <div className="row" style={{ gap: 6 }}>
                  {(
                    [
                      ['w', '폭'],
                      ['d', '깊이'],
                      ['h', '높이'],
                    ] as const
                  ).map(([k, l]) => (
                    <MmInput key={k} label={l} value={item[k]} live disabled={!canWrite} min={k === 'h' ? 50 : 100} max={k === 'h' ? 4000 : 10000} onChange={(x) => sizeItem(k, x)} />
                  ))}
                </div>
              </div>
              {canWrite && (
                <div className="pp-sec">
                  <div className="pp-t">놓기</div>
                  <div className="pp-grid c2">
                    <button className="pb" title="R 키" onClick={() => setItem(rotateItem(item))}>
                      <span className="pb-ic">↻</span>90° 돌리기
                    </button>
                    <button className="pb" onClick={() => setItem({ flip: !item.flip })}>
                      <span className="pb-ic">⇋</span>좌우 뒤집기
                    </button>
                    <button className="pb" title="가장 가까운 벽에 등을 대고 붙여요" onClick={() => setItem(fitToWall(item, data.rooms))}>
                      <span className="pb-ic">⊣</span>벽에 붙이기
                    </button>
                    <button className="pb" onClick={copyItem}>
                      <span className="pb-ic">⧉</span>복사하기
                    </button>
                  </div>
                </div>
              )}
              <div className="pp-sec">
                <div className="pp-t">마감</div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {FURN_FINISHES.map((f) => {
                    const on = item.color === f.color && item.pattern === f.pattern;
                    const thumb = f.pattern === 'plain' ? null : patternThumb(f.pattern, f.color, DESIGN_PATTERNS[f.pattern].tile);
                    return (
                      <button
                        key={f.label}
                        title={f.label}
                        disabled={!canWrite}
                        onClick={() => setItem({ color: f.color, pattern: f.pattern })}
                        style={{ width: 32, height: 32, borderRadius: 8, padding: 0, cursor: 'pointer', border: on ? '2px solid #3b82f6' : '1px solid var(--line)', background: thumb ? `url(${thumb}) center/cover` : f.color }}
                      />
                    );
                  })}
                  <input type="color" value={item.color} disabled={!canWrite} title="다른 색" onChange={(e) => setItem({ color: e.target.value })} style={{ width: 36, height: 32, padding: 2 }} aria-label="색" />
                </div>
                <div className="xs mut">평면의 흰 손잡이나 3D 의 점을 끌어도 크기가 바뀌어요. 굵은 선이 앞면이에요.</div>
              </div>
              {canWrite && (
                <div className="pp-sec">
                  <button className="pb dan wide" onClick={remove}>
                    이 {DESIGN_FURNITURE[item.kind].label} 지우기
                  </button>
                </div>
              )}
            </div>
              ) : (
                <div className="col" style={{ gap: 6, padding: '60px 16px', textAlign: 'center', color: 'var(--tx2, #888)' }}>
                  <b style={{ fontSize: 14 }}>고른 것이 없어요</b>
                  <div className="xs mut">평면도나 3D 에서 방 · 벽 · 문 · 창 · 가구를 누르면 여기에 자세히 나와요.</div>
                </div>
              )}
          </aside>
        )}
      </div>

      {pick && (room || opening) && (
        <FinishPicker
          surface={pick}
          current={pick === 'opening' ? { materialId: opening?.materialId ?? null, color: '#ffffff', pattern: 'plain', tile: 600 } : room![pick]}
          known={mats}
          onClose={() => setPick(null)}
          onLoaded={(ms) => setMats((m) => merge(m, ms))}
          onPick={(f, m) => {
            if (m) setMats((ms) => merge(ms, [m]));
            if (pick === 'opening') setOpening({ materialId: f.materialId });
            else setRoom({ [pick]: f });
            setPick(null);
          }}
        />
      )}
      {toEst && <EstimateDialog designId={id} leadId={v.lead.id} onClose={() => setToEst(false)} />}
      <style>{STUDIO_CSS}</style>
    </div>
  );
  return portal ? createPortal(tree, portal) : null;
}

const STUDIO_CSS = `
.studio-full { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; background: var(--bg); color: var(--tx); }
.studio-top { flex: none; height: 54px; padding: 0 12px; border-bottom: 1px solid var(--line); background: var(--bgs, var(--bg)); }
.studio-bar { flex: none; position: relative; gap: 6px; padding: 7px 12px; border-bottom: 1px solid var(--line); background: var(--bgs, var(--bg)); z-index: 20; }
.studio-pill { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: inherit; font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.studio-pill:hover { background: var(--bg2); }
.studio-pill.on { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }
.studio-pill-n { font-weight: 500; color: var(--muted, #888); }
.studio-pill.on .studio-pill-n { color: #1d4ed8; }
.studio-pill-c { font-size: 10px; opacity: .6; }
.studio-drop { position: absolute; top: calc(100% + 4px); max-width: calc(100vw - 24px); max-height: calc(100vh - 140px); overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 12px 32px rgba(0,0,0,.16); }
.studio-props { flex: none; width: 330px; min-height: 0; overflow-y: auto; border-left: 1px solid var(--line); background: var(--bgs, var(--bg)); }
.pp { display: flex; flex-direction: column; }
.pp-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 14px 14px 12px; background: var(--bgs, var(--bg)); border-bottom: 1px solid var(--line); }
.pp-kind { font-size: 16px; font-weight: 700; }
.pp-x { width: 30px; height: 30px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: inherit; cursor: pointer; font-size: 13px; }
.pp-x:hover { background: var(--bg2, #f2f4f6); }
.pp-sec { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-bottom: 1px solid var(--line); }
.pp-sec:last-child { border-bottom: 0; }
.pp-t { font-size: 12px; font-weight: 700; color: var(--muted, #6b7280); }
.pp-sec input:not([type=color]), .pp-sec select { height: 36px; }
.pp-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.pp-chip { height: 32px; padding: 0 13px; border-radius: 999px; border: 1px solid var(--line2, #d6d9de); background: var(--bg, #fff); color: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.pp-chip:hover:not(:disabled) { background: var(--bg2, #f2f4f6); }
.pp-chip.on { background: #2563eb; border-color: #2563eb; color: #fff; }
.pp-chip:disabled { opacity: .45; cursor: not-allowed; }
.pp-grid { display: grid; gap: 6px; }
.pp-grid.c2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pp-grid.c5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.pb { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 38px; padding: 6px 10px; border-radius: 10px; border: 1px solid var(--line2, #d6d9de); background: var(--bg, #fff); color: inherit; font-size: 13px; font-weight: 600; cursor: pointer; text-align: center; line-height: 1.25; transition: background .12s, border-color .12s; }
.pb:hover:not(:disabled) { background: var(--bg2, #f2f4f6); border-color: #9ca3af; }
.pb:active:not(:disabled) { transform: scale(.98); }
.pb:disabled { opacity: .45; cursor: not-allowed; }
.pb.on { background: #eff6ff; border-color: #3b82f6; color: #1d4ed8; }
.pb.wide { width: 100%; }
.pb.pri { background: #2563eb; border-color: #2563eb; color: #fff; }
.pb.pri:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; }
.pb.dan { color: #dc2626; border-color: #fecaca; background: #fff5f5; }
.pb.dan:hover:not(:disabled) { background: #fee2e2; border-color: #f87171; }
.pb.tile { flex-direction: column; gap: 2px; min-height: 54px; padding: 6px 2px; font-size: 11px; font-weight: 600; }
.pb-ic { font-size: 16px; line-height: 1; }
.pb.tile .pb-ic { font-size: 18px; }
.pb-plus { font-size: 15px; font-weight: 700; color: #2563eb; }
.studio-pane { position: absolute; inset: 0; padding: 12px; }
.studio-nav { gap: 8px; width: 100%; padding: 14px; background: none; border: 0; border-bottom: 1px solid var(--line); text-align: left; cursor: pointer; color: inherit; }
.studio-nav:hover { background: var(--bg2); }
@media (max-width: 900px) { .studio-props.empty { display: none; } .studio-stat { display: none; } .studio-props { position: absolute; right: 0; top: 100px; bottom: 0; z-index: 5; box-shadow: -10px 0 30px rgba(0,0,0,.15); } }
`;

function merge(a: DesignMat[], b: DesignMat[]) {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) m.set(x.id, x);
  return [...m.values()];
}

/** 면 마감 한 줄 (그림 · 이름 · 단가) */
function FinishRow({ label, f, mats, disabled, onClick, empty }: { label: string; f: DesignFinish; mats: DesignMat[]; disabled?: boolean; onClick: () => void; empty?: string }) {
  const m = mats.find((x) => x.id === f.materialId);
  const t = m?.photoUrl ?? patternThumb(f.pattern, f.color, f.tile);
  return (
    <button className="row" disabled={disabled} onClick={onClick} style={{ gap: 8, padding: 8, border: '1px solid var(--line)', borderRadius: 10, background: 'none', textAlign: 'left', cursor: disabled ? 'default' : 'pointer', width: '100%' }}>
      <span style={{ width: 34, height: 34, borderRadius: 8, flex: 'none', background: t ? `center / cover url("${t}")` : f.color, border: '1px solid var(--line)' }} />
      <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
        <b className="sm">{label}</b>
        <span className="xs mut" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {m ? `${matLabel(m)} · ${n(m.price)}원/${m.unit}` : (empty ?? `${DESIGN_PATTERNS[f.pattern].label} · ${f.color}`)}
        </span>
      </span>
    </button>
  );
}

/** mm 를 cm 로 보여 주고 받는다 */
/** 가구 목록: 한 묶음의 그림 카드 (기본 크기 mm). 누르면 바로 놓인다 */
function FurnitureGrid({ group, onAdd }: { group: DesignFurnitureGroup; onAdd: (k: DesignFurnitureKind) => void }) {
  const [imgs, setImgs] = useState<Partial<Record<DesignFurnitureKind, string>>>({});
  const keys = DESIGN_FURNITURE_KEYS.filter((k) => DESIGN_FURNITURE[k].group === group);
  useEffect(() => {
    // 그림은 브라우저에서 한 번 그려 둔다
    const t = setTimeout(() => setImgs((m) => ({ ...m, ...Object.fromEntries(keys.filter((k) => !m[k]).map((k) => [k, furnitureThumb(k)])) })), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group]);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, padding: 10 }}>
      {keys.map((k) => {
        const f = DESIGN_FURNITURE[k];
        return (
          <button
            key={k}
            onClick={() => onAdd(k)}
            title={`${f.label} 더하기`}
            className="col"
            style={{ gap: 2, padding: 6, border: '1px solid var(--line)', borderRadius: 10, background: 'var(--bg, #fff)', cursor: 'pointer', textAlign: 'left', alignItems: 'stretch', color: 'inherit' }}
          >
            <div style={{ aspectRatio: '4 / 3', borderRadius: 6, background: '#f3f4f5', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
              {imgs[k] ? <img src={imgs[k]} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span className="xs mut">…</span>}
            </div>
            <span className="sm" style={{ fontWeight: 600 }}>
              {f.label} <span className="mut">+</span>
            </span>
            <span className="xs mut">
              {f.w} × {f.d} × {f.h}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** cm 로 보이고 mm 로 넘기는 칸. live 면 범위 안 숫자를 치는 대로 바로 넘긴다 (범위 밖은 칸을 떠날 때 맞춘다) */
function MmInput({ label, value, onChange, disabled, min, max, live }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean; min: number; max: number; live?: boolean }) {
  const [t, setT] = useState(String(value / 10));
  // 치는 중인 글자와 같은 값이면 그대로 둔다 (live 로 넘긴 값이 돌아와 커서가 튀지 않게)
  useEffect(() => setT((cur) => (Math.round(Number(cur) * 10) === value && cur.trim() ? cur : String(value / 10))), [value]);
  const commit = () => {
    const x = Math.round(Number(t) * 10);
    if (!Number.isFinite(x) || !t.trim()) return setT(String(value / 10));
    onChange(Math.min(max, Math.max(min, x)));
  };
  return (
    <label className="col xs" style={{ gap: 2, flex: 1, margin: 0 }}>
      <span className="mut">{label} cm</span>
      <input
        value={t}
        disabled={disabled}
        inputMode="decimal"
        onChange={(e) => {
          const v = e.target.value.replace(/[^\d.]/g, '');
          setT(v);
          const x = Math.round(Number(v) * 10);
          if (live && v.trim() && Number.isFinite(x) && x >= min && x <= max && x !== value) onChange(x);
        }}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
}

function FinishPicker({
  surface,
  current,
  known,
  onClose,
  onLoaded,
  onPick,
}: {
  surface: DesignSurface | 'opening';
  current: DesignFinish;
  known: DesignMat[];
  onClose: () => void;
  onLoaded: (m: DesignMat[]) => void;
  onPick: (f: DesignFinish, m?: DesignMat) => void;
}) {
  const [all, setAll] = useState<DesignMat[] | null>(null);
  const [cat, setCat] = useState<string>(SURFACE_CATS[surface][0]);
  const [q, setQ] = useState('');
  const [f, setF] = useState<DesignFinish>(current);
  useEffect(() => {
    api<DesignMat[]>('designs/materials')
      .then((ms) => {
        setAll(ms);
        onLoaded(ms);
      })
      .catch((e: Error) => toast(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const isOpening = surface === 'opening';
  const cats = [...new Set([...SURFACE_CATS[surface], ...(all ?? known).map((m) => m.category)])];
  const list = (all ?? []).filter((m) => (q.trim() ? `${m.brand ?? ''} ${m.name} ${m.spec ?? ''}`.includes(q.trim()) : m.category === cat));
  const title = isOpening ? '문 · 창 제품' : `${DESIGN_SURFACES[surface]} 마감`;
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(780px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <span className="grow" />
          {current.materialId && (
            <button className="btn sm ghost" onClick={() => onPick({ ...f, materialId: null })}>
              제품 빼기
            </button>
          )}
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        {!isOpening && (
          <div className="col" style={{ gap: 8 }}>
            <div className="xs mut">무늬 · 색 (라이브러리 품목을 안 고르면 견적에는 안 들어가요)</div>
            <div className="row wrap" style={{ gap: 6 }}>
              {DESIGN_PATTERN_KEYS.map((p) => {
                const t = patternThumb(p, f.color, DESIGN_PATTERNS[p].tile);
                return (
                  <button
                    key={p}
                    onClick={() => setF({ ...f, pattern: p, tile: DESIGN_PATTERNS[p].tile })}
                    className="col"
                    style={{ gap: 2, alignItems: 'center', padding: 4, borderRadius: 8, background: 'none', border: f.pattern === p ? '2px solid #3b82f6' : '1px solid var(--line)', cursor: 'pointer' }}
                  >
                    <span style={{ width: 48, height: 48, borderRadius: 6, background: t ? `center / cover url("${t}")` : f.color }} />
                    <span className="xs">{DESIGN_PATTERNS[p].label}</span>
                  </button>
                );
              })}
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              {SWATCH.map((c) => (
                <button key={c} aria-label={c} onClick={() => setF({ ...f, color: c })} style={{ width: 28, height: 28, borderRadius: 8, background: c, border: f.color === c ? '2px solid #3b82f6' : '1px solid var(--line)', cursor: 'pointer' }} />
              ))}
              <input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} style={{ width: 44, height: 28, padding: 2 }} aria-label="다른 색" />
              <label className="row xs" style={{ gap: 4, width: 'auto', margin: 0 }}>
                {f.materialId ? '사진 한 장 크기' : '판 · 타일 크기'}
                <input value={f.tile / 10} inputMode="decimal" onChange={(e) => setF({ ...f, tile: Math.max(3, Math.min(300, Number(e.target.value.replace(/[^\d.]/g, '')) || 0)) * 10 })} style={{ width: 64 }} />
                cm
              </label>
              <span className="grow" />
              <button className="btn sm acc" onClick={() => onPick({ ...f, materialId: null })}>
                이 무늬 · 색으로
              </button>
            </div>
          </div>
        )}
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="seg">
            {cats.map((c) => (
              <button key={c} className={cat === c && !q ? 'on' : ''} onClick={() => (setCat(c), setQ(''))}>
                {c}
              </button>
            ))}
          </div>
          <input placeholder="이름 · 브랜드 찾기" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 200 }} />
        </div>
        {!all ? (
          <Empty>불러오는 중…</Empty>
        ) : list.length === 0 ? (
          <Empty>
            이 분류에 마감재가 없어요. <Link href="/mat">마감재 라이브러리</Link>에서 사진과 단가를 넣으면 여기서 고를 수 있어요.
          </Empty>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
            {list.map((m) => (
              <button
                key={m.id}
                onClick={() => onPick({ ...f, materialId: m.id, pattern: m.photoUrl ? f.pattern : (CATEGORY_PATTERN[m.category] ?? f.pattern) }, m)}
                className="col"
                style={{ gap: 4, padding: 6, borderRadius: 10, border: current.materialId === m.id ? '2px solid #3b82f6' : '1px solid var(--line)', background: 'none', textAlign: 'left', cursor: 'pointer' }}
              >
                <span style={{ display: 'block', width: '100%', aspectRatio: '4 / 3', borderRadius: 6, background: m.photoUrl ? `center / cover url("${m.photoUrl}")` : '#eceae6' }} />
                <b className="sm">{matLabel(m)}</b>
                <span className="xs mut">
                  {m.spec ? `${m.spec} · ` : ''}
                  {n(m.price)}원/{m.unit}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface LinesView {
  lines: { space: string; trade: string; name: string; spec: string | null; unit: string; qty: number; price: number; guess: boolean }[];
  noMaterial: number;
  estimates: { id: string; no: string; version: number; title: string; status: string }[];
}

function EstimateDialog({ designId, leadId, onClose }: { designId: string; leadId: string; onClose: () => void }) {
  const [r, setR] = useState<LinesView | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ estimateId: string; no: string; added: number; guess: number } | null>(null);
  useEffect(() => {
    api<LinesView>(`designs/${designId}/lines`)
      .then(setR)
      .catch((e: Error) => toast(e.message));
  }, [designId]);
  const open = (r?.estimates ?? []).filter((e) => e.status !== 'CONTRACTED');
  const go = async () => {
    setBusy(true);
    try {
      setDone(await api(`designs/${designId}/estimate`, { body: target ? { estimateId: target } : {} }));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const total = (r?.lines ?? []).reduce((a, l) => a + Math.round(l.qty * l.price), 0);
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(760px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>견적에 넣기</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        {done ? (
          <div className="col" style={{ gap: 10 }}>
            <div className="note">
              {done.no} 견적에 {done.added}줄을 넣었어요.
              {done.guess ? ` 단위가 박스처럼 면적 · 개수로 셀 수 없는 ${done.guess}줄은 수량을 1로 넣었으니 견적에서 고쳐 주세요.` : ''}
            </div>
            <Link className="btn sm acc" href={`/lead?open=${leadId}&tab=est&est=${done.estimateId}`} style={{ alignSelf: 'flex-start' }}>
              견적서 열기
            </Link>
          </div>
        ) : !r ? (
          <Empty>불러오는 중…</Empty>
        ) : r.lines.length === 0 ? (
          <Empty>마감재를 고른 면 · 문이 없어요. 방을 누르고 바닥 · 벽 · 천장에 마감재 라이브러리 품목을 골라 주세요(무늬 · 색만 고른 면은 견적에 안 들어가요).</Empty>
        ) : (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table className="tbl sm" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>공간</th>
                    <th style={{ textAlign: 'left' }}>공종 · 품명</th>
                    <th style={{ textAlign: 'right' }}>수량</th>
                    <th style={{ textAlign: 'right' }}>단가</th>
                    <th style={{ textAlign: 'right' }}>금액</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{l.space}</td>
                      <td>
                        <span className="xs mut">{l.trade}</span> {l.name}
                        {l.spec && <div className="xs mut">{l.spec}</div>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {l.qty} {l.unit}
                        {l.guess && <span className="tag yel" style={{ marginLeft: 4 }}>확인</span>}
                      </td>
                      <td style={{ textAlign: 'right' }}>{n(l.price)}</td>
                      <td style={{ textAlign: 'right' }}>{n(Math.round(l.qty * l.price))}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td colSpan={4}>합계 (VAT 별도 · 원가는 라이브러리 원가로 채워져요)</td>
                    <td style={{ textAlign: 'right' }}>{n(total)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="xs mut">벽 면적은 문 · 창을 뺀 값이에요. 로스(여유분)는 견적에서 더해 주세요. 마감재를 안 고른 면 {r.noMaterial}곳은 빠져요.</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <select value={target} onChange={(e) => setTarget(e.target.value)} style={{ maxWidth: 360 }}>
                <option value="">새 견적 버전으로</option>
                {open.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.no} v{e.version} {e.title} 뒤에 더하기
                  </option>
                ))}
              </select>
              <span className="grow" />
              <button className="btn sm acc" disabled={busy} onClick={go}>
                {busy ? '넣는 중…' : `${r.lines.length}줄 넣기`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** 네트워크 일을 몇 번 더 해 본다 (2 · 4 · 8초 쉬고). 서버 재시작 · 잠깐 끊김에 그림을 버리지 않게 */
async function again<T>(signal: AbortSignal, fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      // 응답 없이 매달려 있으면 1분에 끊고 다시 (전에는 끝없이 기다려 진행률이 멈춰 보였다)
      let t: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, no) => (t = setTimeout(() => no(new Error('응답이 1분 넘게 없어요')), 60000)));
      try {
        return await Promise.race([fn(), timeout]);
      } finally {
        clearTimeout(t);
      }
    } catch (e) {
      const st = (e as { status?: number }).status;
      // 4xx(잘못된 요청 · 권한)은 다시 해도 같으니 바로
      if (i >= tries - 1 || signal.aborted || (st && st >= 400 && st < 500 && st !== 408 && st !== 429)) throw e;
      await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i));
      if (signal.aborted) throw new DOMException('취소했어요.', 'AbortError');
    }
  }
}
