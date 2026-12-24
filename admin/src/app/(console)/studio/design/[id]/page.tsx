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
import { useDesignTasks, type DesignAiStatus } from '@/components/design-import';
import { uploadDesignPano, uploadDesignShot } from '@/components/interior';
import { panoHash, panoSpot } from '@/components/design-pano';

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
  /** 왼쪽 칸: 들어간 단계 (빈 배열이 첫 화면) */
  const [nav, setNav] = useState<string[]>([]);
  const [side, setSide] = useState(true);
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
  /** 지금 굽는 중인 방 */
  const [baking, setBaking] = useState<{ room: string; left: number; pct: number } | null>(null);
  /** '실사 렌더링 시작'을 눌렀나: 누른 뒤로는 평면도를 보는 동안에도 방마다 굽고, 고친 방은 다시 굽는다 */
  const [bakeOn, setBakeOn] = useState(false);
  // '실사 렌더링 시작'을 안 눌렀어도 3D 로 넘어가면 자동으로 굽기 시작 (다 구운 방은 바로, 나머지는 굽히는 대로)
  useEffect(() => {
    if (mode === '3d') setBakeOn(true);
  }, [mode]);
  // 한 번 굽기를 시작한 시안은 다시 들어와도 남은 방부터 자동으로 이어서 굽는다
  const bakeKey = `pano-bake:${id}`;
  useEffect(() => {
    if (localStorage.getItem(bakeKey)) setBakeOn(true);
  }, [bakeKey]);
  useEffect(() => {
    if (bakeOn) localStorage.setItem(bakeKey, '1');
  }, [bakeOn, bakeKey]);
  // 마우스 · 키보드를 쓰는 동안(그 뒤 0.8초)은 굽기를 쉬어 화면이 버벅이지 않게, 손을 놓으면 다시 전속력
  const lastInput = useRef(0);
  useEffect(() => {
    const on = () => (lastInput.current = performance.now());
    const evs = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const;
    for (const e of evs) window.addEventListener(e, on, { capture: true, passive: true });
    return () => {
      for (const e of evs) window.removeEventListener(e, on, { capture: true });
    };
  }, []);
  const [mats, setMats] = useState<DesignMat[]>([]);
  const [pick, setPick] = useState<DesignSurface | 'opening' | null>(null);
  const [toEst, setToEst] = useState(false);
  const [rendering, setRendering] = useState(false);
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
  // AI 렌더링이 끝나면 캡처만 다시 받는다 (편집 중인 평면은 그대로)
  const reloadShots = useCallback(() => {
    api<DesignView>(`designs/${id}`)
      .then((r) => setV((x) => (x ? { ...x, shots: r.shots } : r)))
      .catch(() => undefined);
  }, [id]);
  const { tasks, reload: reloadTasks } = useDesignTasks(`designId=${id}`, reloadShots);
  const renderingNow = tasks.filter((t) => t.kind === 'render' && t.status === 'running').length;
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
  // 지금 시안과 맞는 360° 만 (방 · 그 방 가구 · 마감이 바뀐 방은 다시 굽는다)
  const freshPanos = useMemo(
    () =>
      data
        ? data.rooms.flatMap((r) => {
            const h = panoHash(data, r);
            const sp = panoSpot(data, r);
            const p = panos.find((q) => q.roomId === r.id && q.hash === h && q.x === sp.x && q.y === sp.y);
            return p?.url ? [{ roomId: r.id, x: p.x, y: p.y, url: p.url }] : [];
          })
        : [],
    [data, panos],
  );
  // 처음 다 구울 때까지는 3D 를 덮고 진행률만 보여 준다 (한 번 다 되면 뒤로는 고친 방만 뒤에서 다시 굽고 덮지 않는다)
  const allBaked = !!data && freshPanos.length >= data.rooms.length;
  /** 지금 굽는 중 (나갈 때 한 번 묻는다) */
  const bakingNow = !!baking;
  useEffect(() => {
    if (!bakingNow) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [bakingNow]);
  const [readyOnce, setReadyOnce] = useState(false);
  useEffect(() => {
    if (allBaked) setReadyOnce(true);
  }, [allBaked]);
  const waitBake = canWrite && !!data && data.rooms.length > 0 && bakeOn && !allBaked && !readyOnce;
  const blockedRef = useRef(false);
  blockedRef.current = mode === '3d' && waitBake;
  /** 전체 진행률 0~1 (다 구운 방 + 지금 굽는 방 진행) — 위 버튼과 3D 덮개가 같은 숫자를 보여 준다 */
  const bakePct = data?.rooms.length ? Math.min(1, (freshPanos.length + (baking?.pct ?? 0)) / data.rooms.length) : 0;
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
  // 평면에서 방을 고르면 3D 도 그 방 360° 자리로
  const selRoom = data?.rooms.some((r) => r.id === sel) ? sel : null;
  useEffect(() => {
    if (selRoom && show3d) view3d.current?.view('walk', selRoom);
  }, [selRoom, show3d]);
  // 360° 굽기 ('실사 렌더링 시작' 뒤): 아직 없는(또는 바뀐) 방을 하나씩 굽고 올린다. 편집하면 하던 것은 멈추고 2.5초 쉰 뒤 다시
  const bakeBusy = false;
  const editedAt = useRef(0);
  useEffect(() => {
    editedAt.current = Date.now();
  }, [data]);
  useEffect(() => {
    if (!bakeOn || !canWrite || !data || !show3d || bakeBusy) {
      setBaking(null);
      return;
    }
    const todo = data.rooms.filter((r) => !freshPanos.some((f) => f.roomId === r.id));
    if (!todo.length) {
      setBaking(null);
      return;
    }
    const first = todo.find((r) => r.id === selRoom) ?? todo.find((r) => r.kind === 'living') ?? todo[0]!;
    const ac = new AbortController();
    const wait = Math.max(300, 2500 - (Date.now() - editedAt.current));
    const t = setTimeout(async () => {
      const hash = panoHash(data, first);
      let last = -1;
      setBaking({ room: first.name, left: todo.length, pct: 0 });
      try {
        const res = await view3d.current!.bake(first.id, {
          signal: ac.signal,
          // 3D 가 진행률 화면으로 덮여 기다리는 중이면 쉬지 않는다 (만질 게 없으니)
          paused: () => !blockedRef.current && performance.now() - lastInput.current < 800,
          onProgress: (pct) => {
            const k = Math.floor(pct * 20);
            if (k !== last) (last = k), setBaking({ room: first.name, left: todo.length, pct });
          },
        });
        const fileId = await uploadDesignPano(res.blob);
        const rec = await api<PanoRec>(`designs/${id}/panos`, { body: { fileId, roomId: first.id, x: res.x, y: res.y, hash } });
        setPanos((ps) => [...ps.filter((p) => p.roomId !== first.id), rec]);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') {
          toast(`360° 실사를 굽지 못했어요: ${(e as Error).message}`);
          setBaking(null);
          setBakeOn(false);
        }
      }
    }, wait);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [bakeOn, data, freshPanos, canWrite, show3d, bakeBusy, id, selRoom]);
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
  /** 고화질 렌더: 미리 구운 360° 실사에서 지금 보는 방향 그대로 한 장 → 캡처 칸에 저장 (계산 없이 바로) */
  const renderHqShot = async () => {
    if (v.shots.length >= DESIGN_MAX_SHOTS) return toast(`캡처는 ${DESIGN_MAX_SHOTS}장까지예요. 안 쓰는 캡처를 지워 주세요.`);
    const h = view3d.current;
    if (!h) return toast('3D 화면이 아직 없어요.');
    if (!freshPanos.length) {
      setBakeOn(true);
      return toast("아직 실사 렌더링이 된 방이 없어요. '실사 렌더링 시작'으로 먼저 구워 주세요.");
    }
    setBusy('고화질 저장 중…');
    try {
      // 360° 자리가 아니면 가장 가까운 구운 자리로 옮겨서 (고른 방이 구워졌으면 그 방)
      if (!h.atPano()) {
        const want = selRoom && freshPanos.some((p) => p.roomId === selRoom) ? selRoom : null;
        if (!(await h.toPano(want))) throw new Error('실사 그림을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      }
      const blob = await h.hq();
      const fileId = await uploadDesignShot(blob);
      const caption = [room?.name, '고화질'].filter(Boolean).join(' ');
      const r = await api<DesignView>(`designs/${id}/shots`, { body: { fileId, caption } });
      setV({ ...r, data, name: v.name });
      toast('고화질 렌더를 캡처 칸에 저장했어요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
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
  const top = nav[nav.length - 1] ?? '';
  const go = (k: string) => setNav((x) => [...x, k]);
  const back = () => setNav((x) => x.slice(0, -1));
  const navTitle: Record<string, string> = { furn: '가구 · 가전 더하기', build: '방 · 문 · 창', rooms: '방 목록', qty: '물량', shots: '캡처' };
  const navRow = (key: string, label: string, sub: string | undefined, onClick: () => void) => (
    <button key={key} className="row studio-nav" onClick={onClick}>
      <span className="sm grow" style={{ fontWeight: 600 }}>
        {label}
      </span>
      {sub && <span className="xs mut">{sub}</span>}
      <span className="mut">›</span>
    </button>
  );

  const sidebar = (
    <div className="col" style={{ gap: 0, minHeight: 0, flex: 1 }}>
      {top && (
        <div className="row" style={{ gap: 6, padding: '8px 10px', borderBottom: '1px solid var(--line)' }}>
          <button className="btn sm ghost" onClick={back}>
            ‹ 뒤로
          </button>
          <b className="sm grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {top.startsWith('furn/') ? top.slice(5) : navTitle[top]}
          </b>
        </div>
      )}
      <div className="col" style={{ gap: 0, overflowY: 'auto', flex: 1, minHeight: 0 }}>
        {!top && (
          <>
            {canWrite && navRow('furn', '가구 · 가전 더하기', `${data.items.length}개 놓임`, () => go('furn'))}
            {canWrite && navRow('build', '방 · 문 · 창', `방 ${data.rooms.length} · 문 ${q.doors} · 창 ${q.windows}`, () => go('build'))}
            {navRow('rooms', '방 목록', `${data.rooms.length}개`, () => go('rooms'))}
            {navRow('qty', '물량', `${q.innerM2}㎡`, () => go('qty'))}
            {navRow('shots', '캡처', `${v.shots.length}/${DESIGN_MAX_SHOTS}`, () => go('shots'))}
            <div className="col" style={{ gap: 8, padding: 12 }}>
          {v.source && (
            <div className="note xs">
              {v.source.label ?? v.source.complex ?? '평면도'}에서 Claude 가 읽어 만든 시안이에요{v.source.scaled && v.source.scaled !== 1 ? ` (전용면적에 맞춰 ${v.source.scaled}배)` : ''}. 치수는 실측으로 확인해 주세요.
              {v.source.note ? ` 읽은 메모: ${v.source.note}` : ''}{' '}
              {v.source.planUrl && (
                <a href={v.source.planUrl} target="_blank" rel="noreferrer">
                  원본 평면도
                </a>
              )}
            </div>
          )}
              <div className="xs mut">
                평면: 방을 누르면 파랗게 골라져요. 벽을 끌면 방 크기가, 고른 방의 파란 꼭짓점을 끌면 모양이 바뀌어요(직각 모서리는 직각 유지). 변 가운데 &lsquo;+&rsquo;를 끌면 꼭짓점이 늘고, 꼭짓점을 두 번 누르면 지워져요. 문 · 창은 끌면 가까운 벽에 붙고, 고른 문 · 창의 양 끝 점을 끌면 폭이 바뀌고, 문을 두 번 누르면 열리는 쪽이 바뀌어요. 고른 것은 Backspace · Delete 로 지워요.
              </div>
            </div>
          </>
        )}
        {top === 'furn' && (
          <>
            {DESIGN_FURNITURE_GROUPS.map((g) => navRow(g, g, `${DESIGN_FURNITURE_KEYS.filter((k) => DESIGN_FURNITURE[k].group === g).length}종`, () => go(`furn/${g}`)))}
            <div className="xs mut" style={{ padding: 12 }}>
              가구는 고른 방(없으면 거실)에 놓이고, 장 · 침대 · 소파처럼 벽에 대는 가구는 가장 가까운 벽에 붙어요.
            </div>
          </>
        )}
        {top.startsWith('furn/') && <FurnitureGrid group={top.slice(5) as DesignFurnitureGroup} onAdd={addItem} />}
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
            title={`캡처 ${v.shots.length}/${DESIGN_MAX_SHOTS}${renderingNow ? ` · AI 렌더링 중 ${renderingNow}장…` : ''}`}
            right={
              canWrite ? (
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn xs" disabled={!v.shots.some((s) => s.kind !== 'render')} title={v.shots.some((s) => s.kind !== 'render') ? '' : '먼저 3D 캡처를 찍어 주세요'} onClick={() => setRendering(true)}>
                    AI 렌더링
                  </button>
                  <label className="row sm" style={{ gap: 6, width: 'auto', margin: 0 }}>
                    <input type="checkbox" checked={v.shared} onChange={(e) => share(e.target.checked)} style={{ width: 'auto' }} />
                    손님 견적 링크에 보이기
                  </label>
                </div>
              ) : undefined
            }
          >
            {tasks
              .filter((t) => t.kind === 'render' && t.status === 'failed' && Date.now() - Date.parse(t.createdAt) < 3_600_000)
              .slice(0, 2)
              .map((t) => (
                <div key={t.id} className="note xs" style={{ marginBottom: 8 }}>
                  AI 렌더링 실패: {t.error}
                </div>
              ))}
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
        <button className="btn sm ghost" title={side ? '왼쪽 칸 접기' : '왼쪽 칸 펴기'} onClick={() => setSide((x) => !x)}>
          ☰
        </button>
        <input value={name} disabled={!canWrite} onChange={(e) => (setName(e.target.value), setDirty(true))} style={{ maxWidth: 200, fontWeight: 700 }} aria-label="시안 이름" />
        <span className="sm mut studio-stat">
          집 {q.innerM2}㎡ ({q.innerPyeong}평) · 방 {data.rooms.length} · 가구 {data.items.length}
        </span>
        <span className="grow" />
        <div className="seg">
          {(
            [
              ['plan', '평면도'],
              ['3d', '3D'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)} style={{ minWidth: 64 }}>
              {l}
            </button>
          ))}
        </div>
        {canWrite && data.rooms.length > 0 && (
          <button
            className={`btn sm ${freshPanos.length >= data.rooms.length ? 'ghost' : bakeOn ? '' : 'acc'}`}
            style={{ marginLeft: 8 }}
            title="방마다 360° 실사를 미리 구워 저장해요(방 하나 15초 남짓). 평면도를 보는 동안에도 계속 굽고, 다 구운 방은 3D 에서 계산 없이 바로 보여요. 굽는 중에 누르면 멈춰요"
            disabled={!bakeOn && freshPanos.length >= data.rooms.length}
            onClick={() => setBakeOn(!bakeOn)}
          >
            {freshPanos.length >= data.rooms.length
              ? `실사 렌더링 완료 ${freshPanos.length}/${data.rooms.length}`
              : !bakeOn
                ? `실사 렌더링 시작 (${data.rooms.length - freshPanos.length}개 방)`
                : baking
                  ? `렌더링 중 ${Math.round(bakePct * 100)}% · ${freshPanos.length}/${data.rooms.length}개 방 ■`
                  : '렌더링 잠깐 쉼 (고치는 중) ■'}
          </button>
        )}
        <span className="grow" />
        {canWrite && (
          <>
            <button
              className="btn sm"
              disabled={!!busy}
              title="미리 구운 360° 실사에서 지금 보는 방향 그대로 사진 한 장을 캡처 칸에 저장해요(바로). 360° 자리(파란 원)가 아니면 가장 가까운 구운 자리로 옮겨 찍어요"
              onClick={() => {
                setMode('3d');
                void renderHqShot();
              }}
            >
              고화질 렌더
            </button>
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
      <div className="row" style={{ flex: 1, minHeight: 0, gap: 0, alignItems: 'stretch' }}>
        {side && (
          <aside className="col studio-side" style={{ width: top === 'qty' ? 560 : 300 }}>
            {sidebar}
          </aside>
        )}
        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
          {/* 평면도 · 3D 는 둘 다 띄워 두고 보이는 것만 바꾼다 (3D 위치 · 360° 굽기가 이어지게, 평면도엔 3D 위치 부채꼴) */}
          <div className="studio-pane" style={{ visibility: mode === 'plan' ? 'visible' : 'hidden', zIndex: mode === 'plan' ? 1 : 0 }}>
            <DesignPlan data={data} selected={sel} onSelect={setSel} onChange={change} readOnly={!canWrite} height="100%" />
          </div>
          <div className="studio-pane" style={{ visibility: mode === '3d' ? 'visible' : 'hidden', zIndex: mode === '3d' ? 1 : 0 }}>
            <div style={{ position: 'relative', height: '100%' }}>
              <Design3D ref={view3d} data={data} photos={photos} selected={sel} lowWalls={false} panos={freshPanos} onPick={setSel} onItemMove={canWrite ? moveItem : undefined} onItemResize={canWrite ? resizeItem3d : undefined} height="100%" />
              {mode === '3d' && waitBake && (
                <div className="col" style={{ position: 'absolute', inset: 0, zIndex: 5, alignItems: 'center', justifyContent: 'center', gap: 14, background: 'rgba(17, 24, 39, 0.82)', color: '#fff', textAlign: 'center', padding: 24 }}>
                  {(() => {
                    const total = data.rooms.length;
                    const pct = bakePct;
                    return (
                      <>
                        <div style={{ fontSize: 18, fontWeight: 700 }}>실사 렌더링 중 {Math.round(pct * 100)}%</div>
                        <div style={{ width: 'min(420px, 80%)', height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.2)' }}>
                          <div style={{ width: `${Math.round(pct * 100)}%`, height: '100%', borderRadius: 4, background: '#60a5fa', transition: 'width .4s' }} />
                        </div>
                        <div className="sm" style={{ opacity: 0.85 }}>
                          {baking ? `${baking.room} 굽는 중 · ` : ''}
                          {freshPanos.length}/{total}개 방 완료
                        </div>
                        <div className="xs" style={{ opacity: 0.7, lineHeight: 1.6 }}>
                          방 하나에 15초 남짓 걸려요. 다 되면 바로 둘러볼 수 있어요.
                          <br />
                          그동안 평면도에서 계속 작업해도 렌더링은 이어져요.
                        </div>
                        <button className="btn sm" onClick={() => setMode('plan')}>
                          평면도 보면서 기다리기
                        </button>
                      </>
                    );
                  })()}
                </div>
              )}
              {data.rooms.length > 0 && (
                <div className="xs" title="파란 원은 방마다 360° 실사 자리: 누르면 그 자리로 가서 바로 사진처럼 보여요. 그 밖의 곳은 일반 3D 로 보여요. 평면에서 방을 고르면 그 방으로 들어가요" style={{ position: 'absolute', left: 10, top: 10, padding: '5px 10px', borderRadius: 999, background: 'rgba(17, 24, 39, 0.66)', color: '#fff' }}>
                  {baking ? `360° 실사 굽는 중: ${baking.room} ${Math.round(baking.pct * 100)}%${baking.left > 1 ? ` · 남은 방 ${baking.left - 1}` : ''}` : `360° 실사 ${freshPanos.length}/${data.rooms.length}개 준비됨${freshPanos.length < data.rooms.length && !bakeOn ? ' · 위 \'실사 렌더링 시작\'' : ''}`}
                </div>
              )}
            </div>
          </div>
        </div>
        {/* 오른쪽 상세 칸은 늘 자리를 지킨다 (골랐다 풀 때마다 평면도 폭 · 위치가 바뀌지 않게) */}
        {(
          <aside className={`col studio-props${room || opening || item ? '' : ' empty'}`}>
            <div className="row" style={{ justifyContent: 'flex-end', padding: '6px 6px 0', minHeight: 30 }}>
              {(room || opening || item) && (
                <button className="btn xs ghost" title="고르기 풀기" onClick={() => setSel(null)}>
                  ✕
                </button>
              )}
            </div>
            <div className="col" style={{ gap: 10, padding: '0 10px 12px' }}>
          {room && rq ? (
            <Card title="방" right={canWrite ? <button className="btn xs ghost" onClick={remove}>지우기</button> : undefined}>
              <div className="col" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 6 }}>
                  <input value={room.name} disabled={!canWrite} maxLength={20} onChange={(e) => setRoom({ name: e.target.value })} aria-label="방 이름" />
                  <select
                    value={room.kind}
                    disabled={!canWrite}
                    onChange={(e) => {
                      const k = e.target.value as DesignRoomKind;
                      setRoom({ kind: k, floor: room.floor.materialId ? room.floor : defaultFinish(k, 'floor'), wall: room.wall.materialId ? room.wall : defaultFinish(k, 'wall') });
                    }}
                    style={{ width: 110 }}
                  >
                    {DESIGN_ROOM_KIND_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {DESIGN_ROOM_KINDS[k].label}
                      </option>
                    ))}
                  </select>
                </div>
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
                  바닥 {rq.floorM2}㎡ ({rq.pyeong}평) · 벽 {rq.wallM2}㎡ · 둘레 {rq.perimeterM}m · 꼭짓점 {room.pts.length}
                </div>
                {canWrite && (
                  <div className="row wrap" style={{ gap: 4 }}>
                    <span className="xs mut">모양</span>
                    <button className="btn xs ghost" onClick={() => setRoom({ pts: rectPts(room.x, room.y, room.w, room.d) })}>
                      □ 사각형
                    </button>
                    {(
                      [
                        ['tr', '┐ 자르기'],
                        ['tl', '┌ 자르기'],
                        ['br', '┘ 자르기'],
                        ['bl', '└ 자르기'],
                      ] as const
                    ).map(([c, l]) => (
                      <button key={c} className="btn xs ghost" title="그 모서리를 가로 · 세로 반씩 잘라 ㄱ자로" onClick={() => setRoom({ pts: lShape(room, c) })}>
                        {l}
                      </button>
                    ))}
                  </div>
                )}
                {DESIGN_SURFACE_KEYS.map((s) => (
                  <FinishRow key={s} label={DESIGN_SURFACES[s]} f={room[s]} mats={mats} disabled={!canWrite} onClick={() => setPick(s)} />
                ))}
                {canWrite && (
                  <div className="row wrap" style={{ gap: 4 }}>
                    {DESIGN_OPENING_KEYS.map((k) => (
                      <button key={k} className="btn xs ghost" onClick={() => addOpening(k)}>
                        + {DESIGN_OPENINGS[k].label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          ) : opening ? (
            <Card title={DESIGN_OPENINGS[opening.kind].label} right={canWrite ? <button className="btn xs ghost" onClick={remove}>지우기</button> : undefined}>
              <div className="col" style={{ gap: 8 }}>
                <select value={opening.kind} disabled={!canWrite} onChange={(e) => setOpening({ kind: e.target.value as DesignOpeningKind })}>
                  {DESIGN_OPENING_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {DESIGN_OPENINGS[k].label}
                    </option>
                  ))}
                </select>
                <div className="row" style={{ gap: 6 }}>
                  <MmInput label="폭" value={opening.w} disabled={!canWrite} min={300} max={8000} onChange={(x) => setOpening({ w: x })} />
                  <MmInput label="높이" value={opening.h} disabled={!canWrite} min={300} max={3000} onChange={(x) => setOpening({ h: x })} />
                  <MmInput label="아래턱" value={opening.sill} disabled={!canWrite} min={0} max={2000} onChange={(x) => setOpening({ sill: x })} />
                </div>
                {opening.kind === 'door' && (
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn sm ghost" style={{ flex: 1 }} disabled={!canWrite} onClick={() => setOpening({ swing: !opening.swing })}>
                      열리는 쪽 바꾸기 (안 ↔ 밖)
                    </button>
                    <button className="btn sm ghost" style={{ flex: 1 }} disabled={!canWrite} onClick={() => setOpening({ hinge: !opening.hinge })}>
                      경첩 좌우 바꾸기
                    </button>
                  </div>
                )}
                <FinishRow
                  label="제품"
                  f={{ materialId: opening.materialId, color: '#ffffff', pattern: 'plain', tile: 600 }}
                  mats={mats}
                  empty="고르면 견적에 개수로 들어가요"
                  disabled={!canWrite}
                  onClick={() => setPick('opening')}
                />
                <div className="xs mut">평면에서 끌면 가까운 벽에 붙어요. 두 방 사이 벽이면 양쪽 방이 같이 써요.{opening.kind === 'door' ? ' 문을 두 번 누르면 열리는 쪽이 바뀌어요. 고른 것은 Backspace · Delete 로 지워요.' : ''}</div>
              </div>
            </Card>
          ) : item ? (
            <Card title={DESIGN_FURNITURE[item.kind].label} right={canWrite ? <button className="btn xs ghost" onClick={remove}>지우기</button> : undefined}>
              <div className="col" style={{ gap: 10 }}>
                <div className="row" style={{ gap: 6 }}>
                  {(
                    [
                      ['w', '폭'],
                      ['d', '깊이'],
                      ['h', '높이'],
                    ] as const
                  ).map(([k, l]) => (
                    <div key={k} className="col" style={{ gap: 4, flex: 1, minWidth: 0 }}>
                      <MmInput label={l} value={item[k]} live disabled={!canWrite} min={k === 'h' ? 50 : 100} max={k === 'h' ? 4000 : 10000} onChange={(x) => sizeItem(k, x)} />
                      {canWrite && (
                        <div className="row" style={{ gap: 2 }}>
                          {[-100, -10, 10, 100].map((dv) => (
                            <button key={dv} className="btn xs ghost" style={{ flex: 1, padding: '2px 0', minWidth: 0 }} title={`${dv > 0 ? '+' : '−'}${Math.abs(dv) / 10}cm`} onClick={() => sizeItem(k, item[k] + dv)}>
                              {dv < 0 ? (dv === -100 ? '−−' : '−') : dv === 100 ? '++' : '+'}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <button className="btn sm" disabled={!canWrite} title="R 키" onClick={() => setItem(rotateItem(item))}>
                    90° 돌리기
                  </button>
                  <button className="btn sm" disabled={!canWrite} onClick={() => setItem({ flip: !item.flip })}>
                    좌우 반전
                  </button>
                  <button className="btn sm" disabled={!canWrite} title="가장 가까운 벽에 등을 대고 붙여요" onClick={() => setItem(fitToWall(item, data.rooms))}>
                    벽에 붙이기
                  </button>
                  <button className="btn sm ghost" disabled={!canWrite} onClick={copyItem}>
                    복사
                  </button>
                </div>
                <div className="col" style={{ gap: 4 }}>
                  <span className="xs mut">마감</span>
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
                          style={{ width: 30, height: 30, borderRadius: 8, padding: 0, cursor: 'pointer', border: on ? '2px solid #3b82f6' : '1px solid var(--line)', background: thumb ? `url(${thumb}) center/cover` : f.color }}
                        />
                      );
                    })}
                    <input type="color" value={item.color} disabled={!canWrite} title="다른 색" onChange={(e) => setItem({ color: e.target.value })} style={{ width: 34, height: 30, padding: 2 }} aria-label="색" />
                  </div>
                </div>
                <div className="xs mut">숫자는 치는 대로 바로 바뀌어요(− · + 1cm, −− · ++ 10cm). 평면의 흰 손잡이 · 3D 의 파란 점(폭 · 깊이) · 초록 점(높이)을 끌어도 돼요. 깊이는 벽 쪽을 그대로 두고 앞으로 늘어요. 굵은 선이 앞면이에요.</div>
              </div>
            </Card>
              ) : (
                <div className="col" style={{ gap: 6, padding: '40px 12px', textAlign: 'center', color: 'var(--tx2, #888)' }}>
                  <b style={{ fontSize: 14 }}>고른 것이 없어요</b>
                  <div className="xs mut">평면도나 3D 에서 방 · 벽 · 문 · 창 · 가구를 누르면 여기에 자세히 나와요.</div>
                </div>
              )}
            </div>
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
      {rendering && (
        <RenderDialog
          designId={id}
          shots={v.shots.filter((s) => s.kind !== 'render')}
          onClose={() => setRendering(false)}
          onStarted={() => {
            setRendering(false);
            reloadTasks();
          }}
        />
      )}
      <style>{STUDIO_CSS}</style>
    </div>
  );
  return portal ? createPortal(tree, portal) : null;
}

const STUDIO_CSS = `
.studio-full { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; background: var(--bg); color: var(--tx); }
.studio-top { flex: none; height: 54px; padding: 0 12px; border-bottom: 1px solid var(--line); background: var(--bgs, var(--bg)); }
.studio-side { flex: none; min-height: 0; border-right: 1px solid var(--line); background: var(--bgs, var(--bg)); transition: width .15s; }
.studio-props { flex: none; width: 330px; min-height: 0; overflow-y: auto; border-left: 1px solid var(--line); background: var(--bgs, var(--bg)); }
.studio-pane { position: absolute; inset: 0; padding: 12px; }
.studio-nav { gap: 8px; width: 100%; padding: 14px; background: none; border: 0; border-bottom: 1px solid var(--line); text-align: left; cursor: pointer; color: inherit; }
.studio-nav:hover { background: var(--bg2); }
@media (max-width: 900px) { .studio-props.empty { display: none; } .studio-stat { display: none; } .studio-props { position: absolute; right: 0; top: 54px; bottom: 0; z-index: 5; box-shadow: -10px 0 30px rgba(0,0,0,.15); } }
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

/** 3D 캡처 한 장 → AI 렌더링 (그림 모델이 실사처럼 다시 그림, 1~2분) */
function RenderDialog({ designId, shots, onClose, onStarted }: { designId: string; shots: DesignView['shots']; onClose: () => void; onStarted: () => void }) {
  const [st, setSt] = useState<DesignAiStatus | null>(null);
  const [shot, setShot] = useState(shots[shots.length - 1]?.id ?? '');
  const [style, setStyle] = useState('natural');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<DesignAiStatus>('designs/ai/status')
      .then(setSt)
      .catch((e: Error) => toast(e.message));
  }, []);
  const go = async () => {
    setBusy(true);
    try {
      await api(`designs/${designId}/render`, { body: { shotId: shot, style, note: note.trim() || undefined } });
      toast('AI 렌더링을 시작했어요. 1~2분 뒤 캡처 칸에 생겨요.');
      onStarted();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const ready = !!st?.render.provider && st.render.left > 0;
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(720px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>AI 렌더링</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="xs mut">
          3D 캡처 구도 · 방 배치 · 마감 색을 그대로 두고 실사처럼 다시 그려요. 손님에게는 &lsquo;AI 예시 이미지&rsquo;로 보여요. 방 안 장면은 3D 아래 &lsquo;들어가 보기&rsquo;로 둘러본 뒤 캡처하면 좋아요.
        </div>
        {st && !st.render.provider && <div className="note xs">서버에 그림 모델 키가 없어요. Cloudtype 환경변수에 GEMINI_API_KEY (또는 OPENAI_API_KEY)를 넣으면 켜져요.</div>}
        {st?.render.provider && <div className="xs mut">오늘 {st.render.left}장 남음 · {st.render.provider === 'gemini' ? 'Google Gemini' : 'OpenAI'}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 8 }}>
          {shots.map((s) => (
            <button key={s.id} onClick={() => setShot(s.id)} style={{ padding: 3, borderRadius: 10, border: shot === s.id ? '2px solid #3b82f6' : '1px solid var(--line)', background: 'none', cursor: 'pointer' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s.url ? <img src={s.url} alt={s.caption ?? '캡처'} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 7 }} /> : <span className="xs mut">사진 없음</span>}
            </button>
          ))}
        </div>
        <div className="seg">
          {(st?.styles ?? []).map((x) => (
            <button key={x.key} className={style === x.key ? 'on' : ''} onClick={() => setStyle(x.key)}>
              {x.label}
            </button>
          ))}
        </div>
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="더 바라는 점 (예: 소파는 베이지 패브릭, 간접조명 넣기)" />
        <div className="row" style={{ gap: 8 }}>
          <span className="grow" />
          <button className="btn sm acc" disabled={busy || !ready || !shot} onClick={go}>
            {busy ? '보내는 중…' : '렌더링 시작'}
          </button>
        </div>
      </div>
    </div>
  );
}
