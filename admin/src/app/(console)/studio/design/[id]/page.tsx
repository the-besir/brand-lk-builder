'use client';

import { useCameFrom } from '@/components/came-from';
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
  designLines,
  designQty,
  fitToWall,
  inPoly,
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
import { Card, Empty, Icon, toast } from '@the-besir/ui';
import { api, useMe, writeClipboard } from '@the-besir/web/client';
import { Design3D, type Design3DHandle } from '@/components/design-3d';
import { DesignPlan, longestEdgeMid } from '@/components/design-plan';
import { viewPose } from '@/components/design-view';
import { uploadDesignShot } from '@/components/interior';
import { patternThumb } from '@/components/design-tex';
import { furnitureThumb } from '@/components/design-furniture';
import { consultUrl } from '@/components/consult-open';
import { useDesignTasks, type DesignAiStatus } from '@/components/design-import';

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
  /** source: AI 실사가 대신하는 원본 3D 캡처 (그 캡처는 목록에서 빠진다) */
  shots: { id: string; kind: 'capture' | 'render'; caption: string | null; url: string | null; source: { id: string; caption: string | null; url: string | null } | null; createdAt: string }[];
  source: { planUrl?: string | null; label?: string | null; complex?: string | null; note?: string; scaled?: number } | null;
  /** 방마다 미리 구운 360° 실사 */
  panos?: PanoRec[];
  /** 마지막으로 '견적에 넣기' 한 견적 */
  estimate?: DesignEst | null;
  updatedAt: string;
}
interface DesignEst {
  id: string;
  no: string;
  version: number;
  status: string;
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
  const from = useCameFrom(['/studio', '/lead', '/consult/*', '/proj/*']);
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
  // 고치기는 평면도에서만. 3D 는 보기 전용 (3D 에서 고치면 집 전체 빛을 다시 구워야 해서, 한 번 구운 뒤 바로 둘러보게)
  const canEdit = canWrite && mode === 'plan';
  /** 위 라벨 바에서 열린 판 (한 번에 하나). 가구 판에서 고른 분류 */
  const [menu, setMenu] = useState<Menu | null>(null);
  /** 물량 단위 */
  const [py, setPy] = useState(false);
  const [furnGroup, setFurnGroup] = useState<DesignFurnitureGroup>('가구');
  const barRef = useRef<HTMLDivElement>(null);
  /** 열린 판의 왼쪽 자리 (누른 알약 아래) */
  const [dropX, setDropX] = useState(12);
  // 판 바깥을 누르거나 Esc 면 닫기
  // 평면도 ↔ 3D 로 바뀌면 알약 자리가 달라져서 판도 따라간다
  useEffect(() => {
    const on = barRef.current?.querySelector<HTMLElement>('.studio-pill.on');
    if (on) setDropX(on.offsetLeft);
  }, [mode, menu]);
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => {
      // 메뉴에서 연 창(AI 실사화 등, body 에 붙는다) 안을 누른 것은 바깥으로 보지 않는다 — 창을 닫아도 캡처 모음이 남게
      const el = e.target as Element | null;
      if (barRef.current && !barRef.current.contains(el) && !el?.closest?.('.modal')) setMenu(null);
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
  const [mats, setMats] = useState<DesignMat[]>([]);
  const [pick, setPick] = useState<DesignSurface | 'opening' | null>(null);
  const [toEst, setToEst] = useState(false);
  /** AI 실사화 창을 연 캡처 */
  const [renderShot, setRenderShot] = useState<string | null>(null);
  /** 원본 3D 캡처를 잠깐 보고 있는 AI 실사 */
  const [peek, setPeek] = useState<string | null>(null);
  /** 한 번에 실사화할 캡처 고르는 중 (null 이면 고르지 않는 중) */
  const [picks, setPicks] = useState<string[] | null>(null);
  /** 고른 캡처로 연 '한 번에 실사화' 창 */
  const [renderMany, setRenderMany] = useState<string[] | null>(null);
  const view3d = useRef<Design3DHandle>(null);

  const load = useCallback(() => {
    api<DesignView>(`designs/${id}`)
      .then((r) => {
        setV(r);
        setData(r.data);
        setName(r.name);
        setMats((m) => merge(m, r.materials));
        setDirty(false);
      })
      .catch((e: Error) => toast(e.message));
  }, [id]);
  useEffect(load, [load]);
  /** AI 실사화: 그림 모델이 있는지 · 오늘 남은 장수 */
  const [ai, setAi] = useState<DesignAiStatus | null>(null);
  const loadAi = useCallback(() => {
    if (me?.access.studio !== 'WRITE') return;
    api<DesignAiStatus>('designs/ai/status')
      .then(setAi)
      .catch(() => setAi(null));
  }, [me?.access.studio]);
  useEffect(loadAi, [loadAi]);
  // AI 실사화가 끝나면 캡처만 다시 받는다 (편집 중인 평면은 그대로)
  const reloadShots = useCallback(() => {
    api<DesignView>(`designs/${id}`)
      .then((r) => setV((x) => (x ? { ...x, shots: r.shots } : r)))
      .catch(() => undefined);
    loadAi();
  }, [id, loadAi]);
  const { tasks: aiTasks, reload: reloadTasks } = useDesignTasks(`designId=${id}`, reloadShots);
  const renderTasks = aiTasks.filter((t) => t.kind === 'render');
  /** 캡처마다 진행 중 · 최근 1시간 실패한 실사화 (서버는 원본 캡처를 input.shotId 에 둔다) */
  const renderOf = (sid: string) => renderTasks.filter((t) => t.input?.shotId === sid);
  /** 이 시안에서 실사화가 돌고 있으면 새로 시작하지 않는다 (끝난 뒤 한 번에 · 하나씩) */
  const rendering = renderTasks.some((t) => t.status === 'running');
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  /** 되돌리기 · 다시 하기. 끄는 동안 잇달아 오는 변경은 한 번으로 묶는다 */
  const past = useRef<DesignData[]>([]);
  const future = useRef<DesignData[]>([]);
  const lastEdit = useRef(0);
  const change = (d: DesignData) => {
    // 숫자 칸은 Enter · 칸 나가기에 같은 값이 두 번 온다 → 되돌리기에 쌓지 않는다
    if (JSON.stringify(d) === JSON.stringify(data)) return;
    const now = Date.now();
    if (data && now - lastEdit.current > 700) past.current = [...past.current.slice(-49), data];
    lastEdit.current = now;
    future.current = [];
    setData(d);
    setDirty(true);
  };
  const step = (from: typeof past, to: typeof past) => {
    const d = from.current.at(-1);
    if (!d || !data) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, data];
    lastEdit.current = 0;
    setData(d);
    setDirty(true);
  };
  const undo = () => step(past, future);
  const redo = () => step(future, past);
  const save = useCallback(async () => {
    if (!data) return false;
    setBusy('저장 중');
    try {
      const r = await api<DesignView>(`designs/${id}`, { method: 'PUT', body: { name: name.trim() || v?.name, data } });
      setV(r);
      setData(r.data);
      setDirty(false);
      toast('저장했어요.');
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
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
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (canEdit && !pick && !toEst && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (pick || toEst) return;
      if (!canEdit || !data || !sel || e.metaKey || e.ctrlKey || e.altKey) return;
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
      lastEdit.current = 0;
      change({ ...data, items: data.items.map((i) => (i.id === sel ? rotateItem(i) : i)) });
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, sel, canEdit, pick, toEst]);

  const photos = useMemo(() => Object.fromEntries(mats.map((m) => [m.id, m.photoUrl])), [mats]);
  // 3D 는 평면도를 볼 때도 숨겨서 띄워 둔다 (위치 부채꼴 · 360° 굽기). 실사 계산은 3D 를 볼 때만
  const show3d = true;
  // 빛 굽기 (2026-12-27): 자리마다 360° 를 굽던 것을 집 전체 빛을 한 번에 굽는 것으로 바꿈 (32평 20초 안팎).
  // 다 구우면 어디로 움직여도 계산 없이 바로 실사처럼 보인다. 3D 는 다 구운 뒤에 연다
  // 굽기는 사람이 '렌더링 시작'을 눌러야 한다 (고칠 때마다 저절로 구우면 버벅여서, 2026-12-27)
  const [light, setLight] = useState<{ pct: number; ok: boolean; busy: boolean; err?: boolean }>({ pct: 0, ok: false, busy: false });
  /** 렌더링이 끝난 뒤 '일반'으로 보는 중 */
  const [plain, setPlain] = useState(false);
  const showLight = (on: boolean) => {
    setPlain(!on);
    view3d.current?.showLight(on);
  };
  /** 구운 빛이 장면과 안 맞아 버려졌을 때 상태 다시 보기 */
  const [lightGen, setLightGen] = useState(0);
  const hasRooms = !!data?.rooms.length;
  /** 지금 굽는 중인 작업 (고치면 멈춘다) */
  const bakeAc = useRef<AbortController | null>(null);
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
  // '위에서 보기'에서 보는 방: 방을 고르면 그 방만. 그 방 가구를 골라도 그대로 있고, 고르기를 풀면 집 전체
  const [lastRoom, setLastRoom] = useState<string | null>(null);
  useEffect(() => {
    if (selRoom) setLastRoom(selRoom);
  }, [selRoom]);
  const selItem = data?.items.find((i) => i.id === sel);
  const keepRoom = data?.rooms.find((r) => r.id === lastRoom);
  const inLast = !!selItem && !!keepRoom && inPoly([selItem.x + itemFoot(selItem).fw / 2, selItem.y + itemFoot(selItem).fd / 2], keepRoom.pts);
  const isoRoom = selRoom ?? (inLast ? lastRoom : null);
  const isoOn = mode === '3d' && look === 'iso';
  /** 고르기 풀기: 방 하나를 보다가 고른 가구면 그 방으로, 아니면 다 푼다 */
  const back = () => setSel(isoOn && !selRoom && isoRoom ? isoRoom : null);
  useEffect(() => {
    if (show3d && look === 'iso') view3d.current?.view('iso', isoRoom);
  }, [isoRoom, show3d, look]);
  useEffect(() => {
    if (show3d && look !== 'iso' && selRoom) view3d.current?.view('walk', selRoom);
  }, [selRoom, show3d, look]);
  useEffect(() => {
    if (!isoOn || !sel || menu) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && back();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  // 고치면(가구 · 방 · 문창 · 마감) 구운 빛이 안 맞으니 굽던 것도 멈추고 '렌더링 시작'을 다시 기다린다.
  // 고르기만 바뀐 것은 3D 가 구운 빛을 그대로 다시 단다 (lightReady)
  useEffect(() => {
    if (!data || !data.rooms.length) return;
    if (view3d.current?.lightReady()) {
      setLight({ pct: 1, ok: true, busy: false });
      return;
    }
    bakeAc.current?.abort();
    bakeAc.current = null;
    setLight({ pct: 0, ok: false, busy: false });
  }, [data, lightGen]);
  useEffect(() => () => bakeAc.current?.abort(), []);
  const startBake = async () => {
    if (!view3d.current || bakeAc.current) return;
    const ac = new AbortController();
    bakeAc.current = ac;
    setLight({ pct: 0, ok: false, busy: true });
    let last = -1;
    try {
      await view3d.current.bakeLight({
        signal: ac.signal,
        onProgress: (pct) => {
          const k = Math.floor(pct * 50);
          if (k !== last && !ac.signal.aborted) (last = k), setLight({ pct, ok: false, busy: true });
        },
      });
      if (!ac.signal.aborted) {
        setPlain(false);
        setLight({ pct: 1, ok: true, busy: false });
      }
    } catch (e) {
      if (ac.signal.aborted || (e as Error).name === 'AbortError') return;
      console.warn('빛 굽기 실패', e);
      setLight({ pct: 0, ok: false, busy: false, err: true });
    } finally {
      if (bakeAc.current === ac) bakeAc.current = null;
    }
  };
  /** 굽는 중에 멈추기. 이어 굽지는 못해 다음에는 처음부터 */
  const stopBake = () => {
    if (!bakeAc.current) return;
    bakeAc.current.abort();
    bakeAc.current = null;
    setLight({ pct: 0, ok: false, busy: false });
    toast('렌더링을 멈췄어요. 다시 시작하면 처음부터 해요.');
  };
  if (!v || !data) {
    return (
      <Card>
        <Empty>불러오는 중</Empty>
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
  // 더할 방: 고른 방(가구를 골랐으면 그 가구가 있는 방, 없으면 거실)
  const near = item ? data.rooms.find((r) => r.x <= item.x && item.x <= r.x + r.w && r.y <= item.y && item.y <= r.y + r.d) : null;
  const host = room ?? near ?? data.rooms.find((r) => r.kind === 'living') ?? data.rooms[0];
  const addItem = (kind: DesignFurnitureKind) => {
    if (data.items.length >= DESIGN_MAX_ITEMS) return toast(`가구는 ${DESIGN_MAX_ITEMS}개까지예요.`);
    const f = DESIGN_FURNITURE[kind];
    // 방 가운데에 놓고, 벽에 붙는 가구는 가장 가까운 벽에 등을 댄다
    const x = host ? host.x + Math.round((host.w - f.w) / 2 / 10) * 10 : 0;
    const y = host ? host.y + Math.round((host.d - f.d) / 2 / 10) * 10 : 0;
    let it: DesignItem = { id: uid('f'), kind, x, y, w: f.w, d: f.d, h: f.h, rot: 0, flip: false, color: f.color, pattern: 'plain' };
    if (f.wall && host) it = fitToWall(it, [host]);
    change({ ...data, items: [...data.items, it] });
    setSel(it.id);
    toast(host ? `${host.name}에 놓았어요: ${f.label}` : `놓았어요: ${f.label}`);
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
    if (!host) return toast('방부터 더해 주세요.');
    if (data.openings.length >= DESIGN_MAX_OPENINGS) return toast(`문 · 창은 ${DESIGN_MAX_OPENINGS}개까지예요.`);
    const [x, y] = longestEdgeMid(host);
    const k = DESIGN_OPENINGS[kind];
    const o: DesignOpening = { id: uid('o'), kind, x, y, w: k.w, h: k.h, sill: k.sill, materialId: null };
    change({ ...data, openings: [...data.openings, o] });
    setSel(o.id);
    toast(`${host.name}의 가장 긴 벽에 놓았어요. 평면도에서 끌어 옮기세요.`);
  };
  const remove = () => {
    lastEdit.current = 0;
    if (room || item || opening) toast('지웠어요. 위쪽 되돌리기로 살릴 수 있어요.');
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
  const capture = async () => {
    if (v.shots.length >= DESIGN_MAX_SHOTS) return toast(`캡처는 ${DESIGN_MAX_SHOTS}장까지예요. 안 쓰는 캡처를 지워 주세요.`);
    if (!view3d.current) return;
    setBusy('찍는 중');
    const keep = sel;
    try {
      // 고른 가구 · 문창 표시(색 · 치수)가 찍히지 않게 잠깐 풀고 찍는다
      if (item || opening) {
        setSel(isoOn ? isoRoom : null);
        await new Promise((ok) => setTimeout(ok, 200));
      }
      const blob = await view3d.current.capture();
      const at = viewPose();
      const where = isoOn ? data.rooms.find((x) => x.id === isoRoom)?.name ?? '집 전체' : at ? data.rooms.find((x) => inPoly([at.x, at.y], x.pts))?.name : undefined;
      const fileId = await uploadDesignShot(blob);
      const r = await api<DesignView>(`designs/${id}/shots`, { body: { fileId, caption: where ?? null } });
      setV({ ...v, shots: r.shots });
      toast(`캡처했어요: ${where ?? '3D 화면'} · '캡처 모음'에 있어요.`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSel(keep);
      setBusy(null);
    }
  };
  const delShot = async (sid: string) => {
    const shot = v.shots.find((x) => x.id === sid);
    if (!confirm(shot?.source ? '이 실사 사진을 지울까요? 원본 3D 캡처가 그 자리로 돌아와요.' : '이 캡처를 지울까요?')) return;
    try {
      const r = await api<DesignView>(`designs/${id}/shots/${sid}`, { method: 'DELETE' });
      setV({ ...v, shots: r.shots });
    } catch (e) {
      toast((e as Error).message);
    }
  };

  /** 제품을 고른 면 · 문창의 예상 금액 (견적에 넣기와 같은 계산) */
  const lines = designLines(data, mats, () => '');
  const roomSum = (nm: string) => lines.filter((l) => l.space === nm).reduce((a, l) => a + Math.round(l.qty * l.price), 0);
  const rq = room ? roomQty(room, data.openings) : null;
  /** 라벨 바 알약 (누르면 아래로 판이 열리고, 다시 누르면 닫힘) */
  const pills: [Menu, string, string][] = [
    ...(canEdit ? ([['furn', '가구 · 가전', `${data.items.length}`], ['build', '방 · 문 · 창', '']] as [Menu, string, string][]) : []),
    ['rooms', '방 목록', `${data.rooms.length}`],
    ['qty', '물량', `${q.innerM2}㎡`],
    ['shots', '캡처 모음', `${v.shots.length}/${DESIGN_MAX_SHOTS}`],
    ['help', '사용법', ''],
  ];
  // 3D 에서는 가구 · 방 · 문창을 더하지 않는다 (판이 열려 있었으면 닫힌 것으로)
  const top = !canEdit && (menu === 'furn' || menu === 'build') ? null : menu;
  const unit = py ? '평' : '㎡';
  const area = (m2: number) => (py ? Math.round((m2 / 3.3058) * 10) / 10 : m2).toLocaleString('ko-KR', { minimumFractionDigits: py ? 1 : 2, maximumFractionDigits: 2 });
  const copyQty = async () => {
    const rows = data.rooms.map((x) => [x.name, roomQty(x, data.openings)] as const);
    const text = [
      ['공간', `바닥(${unit})`, `벽(${unit})`, '둘레(m)', '문', '창'],
      ...rows.map(([nm, x]) => [nm, area(x.floorM2), area(x.wallM2), x.perimeterM, x.doors, x.windows]),
      ['합계', area(q.floorM2), area(q.wallM2), q.perimeterM, q.doors, q.windows],
    ]
      .map((x) => x.join('\t'))
      .join('\n');
    try {
      await writeClipboard(text);
      toast('표를 복사했어요. 엑셀에 붙여 넣으세요.');
    } catch {
      toast('복사하지 못했어요.');
    }
  };
  const head = (title: string, desc: string) => (
    <div className="sm-head">
      <div>
        <h2>{title}</h2>
        <p>{desc}</p>
      </div>
      <button type="button" className="pp-x" title="닫기 (Esc)" aria-label="닫기" onClick={() => setMenu(null)}>
        <Ic n="x" />
      </button>
    </div>
  );
  const hostPick = (label: string) => (
    <label className="sm-host">
      <span>{label}</span>
      <select value={host?.id ?? ''} onChange={(e) => setSel(e.target.value)}>
        {data.rooms.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
  const sidebar = (
    <div className="smn">
      {top === 'source' && v.source && (
        <>
          {head('평면도에서 만든 시안', `${v.source.label ?? v.source.complex ?? '평면도'}을 AI 가 읽어 만들었어요. 치수는 실측으로 확인해 주세요.`)}
          <div className="sm-body">
            {v.source.scaled && v.source.scaled !== 1 ? <p className="sm-note">전용면적에 맞춰 {v.source.scaled}배로 맞췄어요.</p> : null}
            {v.source.note ? <p className="sm-note">읽은 메모: {v.source.note}</p> : null}
            {v.source.planUrl && (
              <a className="pb wide" href={v.source.planUrl} target="_blank" rel="noreferrer">
                원본 평면도 보기
              </a>
            )}
          </div>
        </>
      )}
      {top === 'furn' && (
        <>
          {head('가구 · 가전 놓기', '그림을 누르면 아래에서 고른 방에 놓여요. 놓은 뒤 평면도에서 끌어 옮기세요.')}
          {data.rooms.length > 0 ? (
            <>
              <div className="sm-stick">
                {hostPick('놓을 방')}
                <div className="pp-chips">
                  {DESIGN_FURNITURE_GROUPS.map((g) => (
                    <button key={g} type="button" className={`pp-chip${furnGroup === g ? ' on' : ''}`} aria-pressed={furnGroup === g} onClick={() => setFurnGroup(g)}>
                      {g}
                    </button>
                  ))}
                </div>
              </div>
              <FurnitureGrid group={furnGroup} onAdd={addItem} />
            </>
          ) : (
            <div className="sm-body">
              <button className="pb wide pri" onClick={() => setMenu('build')}>
                방부터 더하기
              </button>
            </div>
          )}
        </>
      )}
      {top === 'build' && (
        <>
          {head('방 · 문 · 창 더하기', '더한 뒤 평면도에서 끌어 자리와 크기를 맞추세요.')}
          <div className="sm-body">
            <section>
              <h3>방</h3>
              <button className="pb wide" onClick={addRoom}>
                + 새 방 (3m × 3m)
              </button>
            </section>
            {host && (
              <section>
                <h3>문 · 창</h3>
                {hostPick('더할 방')}
                <div className="sm-ops">
                  {DESIGN_OPENING_KEYS.map((k) => (
                    <button key={k} type="button" onClick={() => addOpening(k)}>
                      <OpIcon k={k} />
                      <span>
                        <b>{DESIGN_OPENINGS[k].label}</b>
                        <small>
                          {DESIGN_OPENINGS[k].w / 10} × {DESIGN_OPENINGS[k].h / 10}cm
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {data.rooms.length > 0 && (
              <section>
                <h3>자동 배치</h3>
                <p className="sm-note">지금 있는 문 · 창을 모두 지우고 방 배치에 맞춰 새로 놓아요. 고른 문 · 창 제품도 지워져요.</p>
                <button className="pb wide" onClick={() => confirm('문 · 창을 모두 지우고 방 배치에 맞춰 다시 놓을까요? (고른 문 · 창 제품도 지워져요)') && change({ ...data, openings: autoOpenings(data.rooms) })}>
                  문 · 창 전체 다시 놓기
                </button>
              </section>
            )}
          </div>
        </>
      )}
      {top === 'rooms' && (
        <>
          {head('방 목록', '방을 누르면 크기와 마감을 볼 수 있어요.')}
          <div className="sm-body">
            <div className="pp-rooms">
              {data.rooms.map((x) => (
                <button key={x.id} type="button" onClick={() => (setSel(x.id), setMenu(null))}>
                  <i style={{ background: x.floor.color }} />
                  <span className="grow">
                    <b>{x.name}</b>
                  </span>
                  <span className="won">{roomQty(x).floorM2}㎡</span>
                </button>
              ))}
            </div>
            {!data.rooms.length && <p className="sm-note">&lsquo;방 · 문 · 창&rsquo;에서 방을 더해 시작하세요.</p>}
          </div>
        </>
      )}
      {top === 'qty' && (
        <>
          {head('물량', '자재를 주문하거나 견적 낼 때 쓰는 면적이에요. 벽은 문 · 창을 뺀 값이에요.')}
          <div className="sm-body">
            <dl className="sq-sum">
              <div>
                <dt>바닥</dt>
                <dd>
                  {area(q.floorM2)}
                  <small>{unit}</small>
                </dd>
                <dd className="sub">발코니 빼면 {area(q.innerM2)}</dd>
              </div>
              <div>
                <dt>벽</dt>
                <dd>
                  {area(q.wallM2)}
                  <small>{unit}</small>
                </dd>
                <dd className="sub">둘레 {q.perimeterM}m</dd>
              </div>
              <div>
                <dt>문 · 창</dt>
                <dd>
                  {q.doors + q.windows}
                  <small>개</small>
                </dd>
                <dd className="sub">
                  문 {q.doors} · 창 {q.windows}
                </dd>
              </div>
            </dl>
            <div className="sq-bar">
              <h3>방별 물량</h3>
              <div className="seg" role="group" aria-label="면적 단위">
                <button type="button" className={py ? '' : 'on'} aria-pressed={!py} onClick={() => setPy(false)}>
                  ㎡
                </button>
                <button type="button" className={py ? 'on' : ''} aria-pressed={py} onClick={() => setPy(true)}>
                  평
                </button>
              </div>
              <button type="button" className="btn sm" title="엑셀에 붙여 넣을 수 있게 표를 복사해요" onClick={copyQty}>
                표 복사
              </button>
            </div>
            <table className="sq-t">
              <thead>
                <tr>
                  <th>공간</th>
                  <th className="n">바닥 {unit}</th>
                  <th className="n">벽 {unit}</th>
                  <th className="n">둘레 m</th>
                  <th className="n">문</th>
                  <th className="n">창</th>
                </tr>
              </thead>
              <tbody>
                {data.rooms.map((x) => {
                  const y = roomQty(x, data.openings);
                  return (
                    <tr key={x.id} className={`go${sel === x.id ? ' on' : ''}`} onClick={() => setSel(x.id)}>
                      <td>
                        <button type="button">{x.name}</button>
                      </td>
                      <td className="n">{area(y.floorM2)}</td>
                      <td className="n">{area(y.wallM2)}</td>
                      <td className="n">{y.perimeterM.toFixed(1)}</td>
                      <td className="n">{y.doors || '–'}</td>
                      <td className="n">{y.windows || '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="sm-note">방을 누르면 오른쪽에서 마감을 볼 수 있어요. 여유분(로스)은 들어 있지 않아요.</p>
          </div>
        </>
      )}
      {top === 'shots' && (
        <>
          {head(`캡처 모음 ${v.shots.length}/${DESIGN_MAX_SHOTS}`, '찍어 둔 3D 장면이에요. AI 실사화를 하면 실사 사진이 그 자리를 대신해요.')}
          <div className="sm-body">
            {canWrite && ai?.render.provider && (
              <p className="sm-note">
                AI 실사화(회사 전체): 오늘 {ai.render.left == null ? `${ai.render.used ?? 0}장 만듦` : `${ai.render.left}장 남음`}
                {renderTasks.some((t) => t.status === 'running') ? ` · 만드는 중 ${renderTasks.filter((t) => t.status === 'running').length}장 (보통 20초쯤 뒤 캡처 자리에 들어가요)` : ''}
              </p>
            )}
            {canWrite && mode !== '3d' && (
              <button type="button" className="pb wide pri" disabled={!data.rooms.length} onClick={() => (setMode('3d'), setMenu(null))}>
                3D 화면으로 가서 찍기
              </button>
            )}
            {canWrite && ai?.render.provider && (() => {
              // 아직 실사가 없고 만드는 중도 아닌 3D 캡처
              const free = v.shots.filter((x) => x.kind !== 'render' && x.url && !renderOf(x.id).some((t) => t.status === 'running'));
              if (!free.length) return null;
              if (!picks)
                return (
                  <button type="button" className="pb wide" disabled={ai.render.left === 0 || rendering} title={rendering ? '지금 만드는 실사화가 끝나면 할 수 있어요' : ''} onClick={() => setPicks(free.map((x) => x.id))}>
                    실사 안 된 캡처 골라 한 번에 실사화 ({free.length}장)
                  </button>
                );
              const n = picks.filter((pid) => free.some((x) => x.id === pid)).length;
              return (
                <div className="sm-pickbar">
                  <span>{n}장 골랐어요</span>
                  <button type="button" className="pb" onClick={() => setPicks(n === free.length ? [] : free.map((x) => x.id))}>
                    {n === free.length ? '모두 빼기' : '모두 고르기'}
                  </button>
                  <button type="button" className="pb" onClick={() => setPicks(null)}>
                    그만 고르기
                  </button>
                  <button type="button" className="pb pri" disabled={!n} onClick={() => setRenderMany(picks.filter((pid) => free.some((x) => x.id === pid)))}>
                    {n}장 실사화
                  </button>
                </div>
              );
            })()}
            {v.shots.length === 0 ? (
              <p className="sm-empty">아직 찍은 장면이 없어요.{mode === '3d' && canWrite ? <><br />3D 화면 위쪽의 &lsquo;캡처&rsquo;를 누르면 여기에 모여요.</> : null}</p>
            ) : (
              <div className="sm-shots">
                {v.shots.map((x) => {
                  const orig = peek === x.id && x.source?.url ? x.source : null;
                  const url = orig ? orig.url : x.url;
                  return (
                  <figure key={x.id}>
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer" title="크게 보기" className={orig ? 'sm-orig' : undefined}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt={orig ? (orig.caption ?? '원본 3D 캡처') : (x.caption ?? '3D 캡처')} />
                        {orig && <span className="sm-tag">원본 3D</span>}
                      </a>
                    ) : (
                      <div className="sm-empty">사진을 못 불러왔어요</div>
                    )}
                    {picks && x.kind !== 'render' && x.url && !renderOf(x.id).some((t) => t.status === 'running') && (
                      <label className="sm-pick">
                        <input type="checkbox" checked={picks.includes(x.id)} onChange={(e) => setPicks((p) => (p ? (e.target.checked ? [...p, x.id] : p.filter((q) => q !== x.id)) : p))} />
                        실사화할 캡처로 고르기
                      </label>
                    )}
                    <figcaption>
                      <span>
                        {orig ? `원본 3D${orig.caption ? ` · ${orig.caption}` : ''}` : (x.caption ?? '3D 화면')}
                        {x.kind === 'render' && !orig && <span className="sm-ai">AI</span>}
                      </span>
                      {canWrite && (
                        <button type="button" className="pp-x" title="캡처 지우기" aria-label="캡처 지우기" onClick={() => delShot(x.id)}>
                          <Ic n="x" />
                        </button>
                      )}
                    </figcaption>
                    {x.source?.url && (
                      <button type="button" className="pb wide" onClick={() => setPeek(orig ? null : x.id)}>
                        {orig ? '실사 사진 보기' : '원본 3D 보기'}
                      </button>
                    )}
                    {canWrite && (x.kind !== 'render' || x.source) && ai?.render.provider && (() => {
                      const ts = renderOf(x.source?.id ?? x.id);
                      const going = ts.filter((t) => t.status === 'running').length;
                      const failed = ts.find((t) => t.status === 'failed' && Date.now() - Date.parse(t.createdAt) < 3_600_000 && !ts.some((o) => o.status !== 'failed' && Date.parse(o.createdAt) > Date.parse(t.createdAt)));
                      return (
                        <>
                          <button
                            type="button"
                            className="pb wide"
                            disabled={!x.url || ai.render.left === 0 || rendering}
                            title={ai.render.left === 0 ? '오늘 AI 실사화 횟수를 다 썼어요' : rendering && !going ? '지금 만드는 실사화가 끝나면 할 수 있어요' : ''}
                            onClick={() => setRenderShot(x.id)}
                          >
                            {going ? 'AI 실사화 만드는 중' : rendering ? '다른 실사화가 끝난 뒤' : x.source ? '다른 느낌으로 다시' : 'AI 실사화'}
                          </button>
                          {failed && <p className="sm-fail">AI 실사화 실패: {failed.error ?? '원인을 알 수 없어요'}</p>}
                        </>
                      );
                    })()}
                  </figure>
                  );
                })}
              </div>
            )}
            {canWrite && (
              <label className="sm-share">
                <input type="checkbox" checked={v.shared} onChange={(e) => share(e.target.checked)} />
                <span>
                  <b>손님 견적 링크에 보이기</b>
                  <small>{v.shots.length ? '켜면 위 장면이 모두 손님에게 보여요.' : '켜 두면 장면을 찍는 대로 손님에게 보여요.'}</small>
                </span>
              </label>
            )}
          </div>
        </>
      )}
      {top === 'help' && (
        <>
          {head('사용법', '평면도에서 고치고, 3D 에서 확인해요.')}
          <div className="sm-body">
            {(mode === '3d' ? [...HELP].reverse() : HELP).map(([t, rows]) => (
              <section key={t}>
                <h3>{t}</h3>
                <dl className="sm-help">
                  {rows.map(([a, b]) => (
                    <div key={a}>
                      <dt>{a}</dt>
                      <dd>{b}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );

  const tree = (
    <div className="studio-full">
      <div className="row studio-top" style={{ gap: 8 }}>
        <input value={name} disabled={!canWrite} onChange={(e) => (setName(e.target.value), setDirty(true))} style={{ maxWidth: 200, fontWeight: 600 }} aria-label="시안 이름" />
        {canEdit && (
          <>
            <button className="btn sm ghost studio-ic" title="되돌리기 (⌘Z · Ctrl+Z)" aria-label="되돌리기" disabled={!past.current.length} onClick={undo}>
              <Ic n="undo" />
            </button>
            <button className="btn sm ghost studio-ic" title="다시 하기 (⇧⌘Z · Ctrl+Shift+Z)" aria-label="다시 하기" disabled={!future.current.length} onClick={redo}>
              <Ic n="redo" />
            </button>
          </>
        )}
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
        {mode === 'plan' && (light.ok || light.busy) && (
          <button
            type="button"
            className={`tag studio-light${light.ok ? ' grn' : ''}`}
            onClick={() => setMode('3d')}
            title="집 전체의 빛(햇빛 · 천장 등 · 벽에 튕긴 빛)을 한 번에 계산해요(32평 20초 안팎). 3D 화면의 '렌더링 시작'을 누르면 시작하고, 다 되면 어디로 움직여도 바로 보여요. 가구 · 방을 고치면 다시 눌러 주세요"
          >
            {light.ok ? '실사 렌더링 완료' : light.busy ? `실사 렌더링 중 ${Math.round(light.pct * 100)}%` : ''}
          </button>
        )}
        <span className="grow" />
        {canWrite && (
          <>
            <button className="btn sm" disabled={!!busy} title="저장하지 않은 변경이 있으면 저장부터 하고 넣어요" onClick={async () => (!dirty || (await save())) && setToEst(true)}>
              견적에 넣기
            </button>
            {v?.estimate && (
              <Link className="tag grn" href={`/studio/est/${v.estimate.id}`} title="이 시안을 마지막으로 넣은 견적이에요. 누르면 견적서가 열려요">
                견적 있음 · {v.estimate.no} v{v.estimate.version}
              </Link>
            )}
            <button className={`btn sm ${dirty ? 'acc' : 'ghost'}`} disabled={!!busy || !dirty} onClick={save}>
              {busy ?? (dirty ? '저장' : '저장됨')}
            </button>
          </>
        )}
        <Link
          className="btn sm"
          href={from ?? consultUrl(v.lead.id, { tab: '3d' })}
          style={{ textDecoration: 'none' }}
          title={from ? '들어온 화면으로 돌아가요' : `${v.lead.name}님 화면으로 나가요`}
          onClick={(e) => {
            const why = [dirty && '저장하지 않은 변경이 있어요.'].filter(Boolean).join('\n');
            if (why && !confirm(`${why}\n그래도 나갈까요?`)) e.preventDefault();
          }}
        >
          나가기
        </Link>
      </div>
      {/* 라벨 바: 알약을 누르면 아래로 판이 떠서 열린다 (평면도 · 3D 크기는 그대로) */}
      <div ref={barRef} className="row studio-bar">
        {pills.map(([k, l, n]) => (
          <button key={k} type="button" className={`chip studio-pill${k === 'rooms' ? ' narrow' : ''}${menu === k ? ' on' : ''}`} onClick={(e) => (setDropX(e.currentTarget.offsetLeft), setMenu((x) => (x === k ? null : k)))}>
            {l}
            {n && <span className="studio-pill-n">{n}</span>}
            <Icon name="chevD" size={14} />
          </button>
        ))}
        <span className="grow" />
        {v.source && (
          <button type="button" className={`chip studio-pill${menu === 'source' ? ' on' : ''}`} title="Claude 가 평면도를 읽어 만든 시안" onClick={() => setMenu((x) => (x === 'source' ? null : 'source'))}>
            평면도에서 만든 시안
          </button>
        )}
        {menu && (
          <div className="studio-drop" style={{ width: DROP_W, ...(menu === 'source' ? { right: 16 } : { left: `max(16px, min(${dropX}px, calc(100% - ${DROP_W + 16}px)))` }) }}>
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
              <Design3D ref={view3d} data={data} photos={photos} selected={sel} lowWalls={false} onLightLost={() => setLightGen((n) => n + 1)} onPick={setSel} onItemMove={canEdit ? moveItem : undefined} onItemResize={canEdit ? resizeItem3d : undefined} height="100%" />
              {data.rooms.length > 0 && (
                <div className="row" style={{ position: 'absolute', left: 10, top: 10, zIndex: 6, gap: 8, alignItems: 'center' }}>
                  <div className="seg" style={{ background: 'rgba(255,255,255,.94)' }}>
                    {(
                      [
                        ['pano', '방 안에서'],
                        ['iso', '위에서 보기'],
                      ] as const
                    ).map(([k, l]) => (
                      <button
                        key={k}
                        className={look === k ? 'on' : ''}
                        title={k === 'iso' ? '위에서 비스듬히 (고른 방, 없으면 집 전체). 끌면 돌리기 · 휠 확대' : '방 안 눈높이로 실사처럼 (집 전체 빛을 미리 계산해 어디로 움직여도 바로 보여요)'}
                        onClick={() => {
                          setLook(k);
                          if (k === 'pano') view3d.current?.view('walk', selRoom);
                        }}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  {light.busy ? (
                    <div className="studio-bake">
                      <span role="status">렌더링 중 {Math.round(light.pct * 100)}%</span>
                      <button type="button" className="btn sm" title="렌더링 멈추기 (다시 시작하면 처음부터 해요)" onClick={stopBake}>
                        멈추기
                      </button>
                    </div>
                  ) : light.ok ? (
                    <div className="seg" role="group" aria-label="렌더링 보기" style={{ background: 'rgba(255,255,255,.94)' }}>
                      <button type="button" className={plain ? '' : 'on'} aria-pressed={!plain} title="렌더링한 빛으로 보기" onClick={() => showLight(true)}>
                        렌더링
                      </button>
                      <button type="button" className={plain ? 'on' : ''} aria-pressed={plain} title="렌더링 전 모습으로 보기 (결과는 지워지지 않아요)" onClick={() => showLight(false)}>
                        일반
                      </button>
                    </div>
                  ) : (
                    <button
                      className="btn sm acc"
                      title="집 전체의 빛을 한 번에 계산해요(32평 20초 안팎). 다 되면 어디로 움직여도 바로 실사로 보여요. 가구 · 방을 고치면 다시 눌러 주세요"
                      onClick={() => void startBake()}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      {light.err ? '다시 렌더링' : '렌더링 시작'}
                    </button>
                  )}
                  {canWrite && (
                    <button type="button" className="btn sm studio-shot" disabled={!!busy} title="지금 보이는 3D 화면을 찍어 '캡처 모음'에 넣어요" onClick={capture}>
                      <Ic n="cam" />
                      {busy === '찍는 중' ? busy : '캡처'}
                    </button>
                  )}
                </div>
              )}
              {isoOn && isoRoom && (
                <div className="studio-iso">
                  <button type="button" className="btn sm" title="집 전체로 돌아가기 (Esc)" onClick={() => setSel(null)}>
                    <Icon name="chevL" size={16} />집 전체
                  </button>
                  <b>{data.rooms.find((r) => r.id === isoRoom)?.name}만 보는 중</b>
                </div>
              )}
              {isoOn && data.rooms.length > 0 && (
                <div className="studio-hint">{isoRoom ? '가구를 누르면 오른쪽에 자세히 나와요 · 끌면 돌리기 · 휠로 확대' : '방을 누르면 그 방만 크게 보여요 · 끌면 돌리기 · 휠로 확대'}</div>
              )}
            </div>
          </div>
        </div>
        {/* 오른쪽 상세 칸은 늘 자리를 지킨다 (골랐다 풀 때마다 평면도 폭 · 위치가 바뀌지 않게) */}
        {(
          <aside key={sel ?? 'home'} className={`col studio-props${room || opening || item ? '' : ' idle'}`}>
          {canWrite && mode === '3d' && (room || opening || item) && (
            <div className="row xs" style={{ gap: 8, margin: '10px 12px 0', padding: '8px 10px', borderRadius: 8, background: 'var(--bg2)', alignItems: 'center' }}>
              <span className="grow mut">3D 에서는 보기만 해요. 바꾸려면 평면도에서 바꿔 주세요.</span>
              <button className="btn xs" onClick={() => setMode('plan')}>
                평면도로
              </button>
            </div>
          )}
          {room && rq ? (
            <div className="pp">
              <div className="pp-head">
                <span className="pp-kind">방</span>
                <button className="pp-x" title="고르기 풀기" onClick={() => setSel(null)} aria-label="고르기 풀기"><Ic n="x" /></button>
              </div>
              <div className="pp-sec">
                <div className="pp-t">이름</div>
                <input value={room.name} disabled={!canEdit} maxLength={20} onChange={(e) => setRoom({ name: e.target.value })} aria-label="방 이름" />
                <div className="pp-t">종류</div>
                {/* 드롭다운 대신 한눈에 보이는 라벨 — 누르면 바로 바뀐다 */}
                <div className="pp-chips">
                  {DESIGN_ROOM_KIND_KEYS.map((k) => (
                    <button
                      key={k}
                      className={`pp-chip${room.kind === k ? ' on' : ''}`}
                      disabled={!canEdit}
                      onClick={() => room.kind !== k && setRoom({ kind: k, floor: room.floor.materialId ? room.floor : defaultFinish(k, 'floor'), wall: room.wall.materialId ? room.wall : defaultFinish(k, 'wall') })}
                    >
                      {DESIGN_ROOM_KINDS[k].label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pp-sec">
                <div className="pp-t row">
                  <span className="grow">마감</span>
                  {roomSum(room.name) > 0 && <b className="pp-sum">{n(roomSum(room.name))}원</b>}
                </div>
                <div className="pp-grid c3">
                  {DESIGN_SURFACE_KEYS.map((s) => (
                    <FinishCard key={s} label={DESIGN_SURFACES[s]} f={room[s]} mats={mats} disabled={!canEdit} onClick={() => setPick(s)} />
                  ))}
                </div>
                {DESIGN_SURFACE_KEYS.some((s) => !room[s].materialId) && <div className="xs mut">제품을 고른 면만 견적에 들어가요.</div>}
                {canEdit && data.rooms.length > 1 && (
                  <CopyFinish
                    key={room.id}
                    room={room}
                    rooms={data.rooms}
                    onApply={(ids, ks) => {
                      lastEdit.current = 0;
                      change({ ...data, rooms: data.rooms.map((x) => (ids.includes(x.id) ? { ...x, ...Object.fromEntries(ks.map((k) => [k, { ...room[k] }])) } : x)) });
                      toast(`${ids.length}개 방에 같은 마감을 넣었어요.`);
                    }}
                  />
                )}
              </div>
              {mode === 'plan' && (
                <div className="pp-sec">
                  <div className="pp-grid c2">
                  <button
                    className="pb"
                    title="3D 를 이 방 360° 자리에서 시작해요. 실사로 보려면 3D 화면의 렌더링 시작을 눌러 주세요"
                    onClick={() => {
                      setLook('pano');
                      setMode('3d');
                      view3d.current?.view('walk', room.id);
                    }}
                  >
                    <Ic n="cube" />3D로 보기
                  </button>
                  <button
                    className="pb"
                    title="이 방을 위에서 비스듬히 내려다봐요(1.2m 위는 잘라 방 안이 보이게). 실사 렌더링을 기다리지 않고 바로 보여요"
                    onClick={() => {
                      setLook('iso');
                      setMode('3d');
                      view3d.current?.view('iso', room.id);
                    }}
                  >
                    <Ic n="iso" />위에서 보기
                  </button>
                  </div>
                </div>
              )}
              <div className="pp-sec">
                <div className="pp-t">크기</div>
                <div className="row" style={{ gap: 6 }}>
                  {isRect(room) && (
                    <>
                      <MmInput label="가로" value={room.w} disabled={!canEdit} min={300} max={30000} onChange={(x) => setRoom({ pts: rectPts(room.x, room.y, x, room.d) })} />
                      <MmInput label="세로" value={room.d} disabled={!canEdit} min={300} max={30000} onChange={(x) => setRoom({ pts: rectPts(room.x, room.y, room.w, x) })} />
                    </>
                  )}
                  <MmInput label="천장 높이" value={room.h} disabled={!canEdit} min={1800} max={6000} onChange={(x) => setRoom({ h: x })} />
                </div>
                <div className="xs mut">
                  바닥 {rq.floorM2}㎡ ({rq.pyeong}평) · 벽 {rq.wallM2}㎡ · 둘레 {rq.perimeterM}m
                </div>
              </div>
              {canEdit && (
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
                            <polygon points={ic} fill={on ? 'rgba(255,255,255,.25)' : 'var(--white)'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                          </svg>
                        </button>
                      );
                    })}
                  </div>
                  <div className="xs mut">누르면 그 모양으로 바뀌어요. 꼭짓점은 평면에서 끌어 옮겨요.</div>
                </div>
              )}
              {canEdit && (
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
              {canEdit && (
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
                <button className="pp-x" title="고르기 풀기" onClick={() => setSel(null)} aria-label="고르기 풀기"><Ic n="x" /></button>
              </div>
              <div className="pp-sec">
                <div className="pp-t">종류</div>
                <div className="pp-grid c2">
                  {DESIGN_OPENING_KEYS.map((k) => (
                    <button
                      key={k}
                      className={`pb${opening.kind === k ? ' on' : ''}`}
                      disabled={!canEdit}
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
                  <MmInput label="폭" value={opening.w} disabled={!canEdit} min={300} max={8000} onChange={(x) => setOpening({ w: x })} />
                  <MmInput label="높이" value={opening.h} disabled={!canEdit} min={300} max={3000} onChange={(x) => setOpening({ h: x })} />
                  <MmInput label="바닥에서" value={opening.sill} disabled={!canEdit} min={0} max={2000} onChange={(x) => setOpening({ sill: x })} />
                </div>
              </div>
              {isDoorKind(opening.kind) && (
                <div className="pp-sec">
                  <div className="pp-t">여는 방향</div>
                  <div className="pp-grid c2">
                    <button className="pb" disabled={!canEdit} onClick={() => setOpening({ swing: !opening.swing })}>
                      <Ic n="ud" />
                      {opening.kind === 'sliding' ? '붙는 면 안 ↔ 밖' : '열리는 쪽 안 ↔ 밖'}
                    </button>
                    {opening.kind !== 'double' && (
                      <button className="pb" disabled={!canEdit} onClick={() => setOpening({ hinge: !opening.hinge })}>
                        <Ic n="lr" />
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
                  disabled={!canEdit}
                  onClick={() => setPick('opening')}
                />
                <div className="xs mut">평면에서 끌면 가까운 벽에 붙고, 양 끝 점을 끌면 폭이 바뀌어요.</div>
              </div>
              {canEdit && (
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
                <button className="pp-x" title="고르기 풀기" onClick={back} aria-label="고르기 풀기"><Ic n="x" /></button>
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
                    <MmInput key={k} label={l} value={item[k]} live disabled={!canEdit} min={k === 'h' ? 50 : 100} max={k === 'h' ? 4000 : 10000} onChange={(x) => sizeItem(k, x)} />
                  ))}
                </div>
              </div>
              {canEdit && (
                <div className="pp-sec">
                  <div className="pp-t">놓기</div>
                  <div className="pp-grid c2">
                    <button className="pb" title="R 키" onClick={() => setItem(rotateItem(item))}>
                      <Ic n="rot" />90° 돌리기
                    </button>
                    <button className="pb" onClick={() => setItem({ flip: !item.flip })}>
                      <Ic n="flip" />좌우 뒤집기
                    </button>
                    <button className="pb" title="가장 가까운 벽에 등을 대고 붙여요" onClick={() => setItem(fitToWall(item, data.rooms))}>
                      <Ic n="wall" />벽에 붙이기
                    </button>
                    <button className="pb" onClick={copyItem}>
                      <Icon name="copy" size={16} />복사하기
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
                        disabled={!canEdit}
                        onClick={() => setItem({ color: f.color, pattern: f.pattern })}
                        style={{ width: 32, height: 32, borderRadius: 8, padding: 0, cursor: 'pointer', border: '1px solid var(--line)', boxShadow: on ? '0 0 0 2px var(--white), 0 0 0 4px var(--cool-900)' : 'none', background: thumb ? `url(${thumb}) center/cover` : f.color }}
                      />
                    );
                  })}
                  <input type="color" value={item.color} disabled={!canEdit} title="다른 색" onChange={(e) => setItem({ color: e.target.value })} style={{ width: 36, height: 32, padding: 2 }} aria-label="색" />
                </div>
                <div className="xs mut">평면의 흰 손잡이를 끌어도 크기가 바뀌어요. 굵은 선이 앞면이에요.</div>
              </div>
              {canEdit && (
                <div className="pp-sec">
                  <button className="pb dan wide" onClick={remove}>
                    이 {DESIGN_FURNITURE[item.kind].label} 지우기
                  </button>
                </div>
              )}
            </div>
              ) : (
                <div className="pp">
                  <div className="pp-head">
                    <span className="pp-kind">집 전체</span>
                  </div>
                  <div className="pp-sec">
                    <div className="pp-total">
                      <span className="xs">예상 마감 금액</span>
                      <b>{n(lines.reduce((a, l) => a + Math.round(l.qty * l.price), 0))}원</b>
                      <span className="xs mut">
                        제품을 고른 면 {data.rooms.reduce((a, r) => a + DESIGN_SURFACE_KEYS.filter((k) => r[k].materialId).length, 0)}/{data.rooms.length * 3} · 부가세 별도
                      </span>
                    </div>
                  </div>
                  <div className="pp-sec">
                    <div className="pp-t">방 {data.rooms.length}</div>
                    <div className="pp-rooms">
                      {data.rooms.map((r) => {
                        const won = roomSum(r.name);
                        const t = mats.find((m) => m.id === r.floor.materialId)?.photoUrl ?? patternThumb(r.floor.pattern, r.floor.color, r.floor.tile);
                        return (
                          <button key={r.id} onClick={() => setSel(r.id)}>
                            <i style={{ background: t ? `center / cover url("${t}")` : r.floor.color }} />
                            <span className="grow">
                              <b>{r.name}</b>
                              <small>{roomQty(r).floorM2}㎡</small>
                            </span>
                            <span className={won ? 'won' : 'won off'}>{won ? `${n(won)}원` : '제품 안 고름'}</span>
                          </button>
                        );
                      })}
                    </div>
                    {!data.rooms.length && <div className="sm mut">&lsquo;방 · 문 · 창&rsquo;에서 방을 더해 시작해요.</div>}
                  </div>
                </div>
              )}
          </aside>
        )}
      </div>

      {pick && (room || opening) && (
        <FinishPicker
          key={pick}
          surface={pick}
          title={pick === 'opening' ? `${DESIGN_OPENINGS[opening!.kind].label} 제품` : `${room!.name} ${DESIGN_SURFACES[pick]} 마감`}
          costOf={(f, m) => {
            if (pick === 'opening') return { won: m.price, qty: 1 };
            const l = designLines({ ...data, rooms: [{ ...room!, [pick]: f }] }, merge(mats, [m]), () => '').find((x) => x.surface === pick);
            return { won: l ? Math.round(l.qty * l.price) : 0, qty: l?.qty ?? 0 };
          }}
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
      {toEst && (
        <EstimateDialog
          designId={id}
          leadId={v.lead.id}
          last={v.estimate ?? null}
          onClose={() => {
            setToEst(false);
            load();
          }}
        />
      )}
      <style>{STUDIO_CSS}</style>
      {(renderShot || renderMany) &&
        createPortal(
          <RenderDialog
            designId={id}
            shot={renderShot ? (v.shots.find((x) => x.id === renderShot) ?? null) : null}
            many={renderMany ? v.shots.filter((x) => renderMany.includes(x.id)) : undefined}
            status={ai}
            onClose={() => (setRenderShot(null), setRenderMany(null))}
            onStarted={() => {
              setRenderShot(null);
              setRenderMany(null);
              setPicks(null);
              reloadTasks();
              loadAi();
            }}
          />,
          document.body,
        )}
    </div>
  );
  return portal ? createPortal(tree, portal) : null;
}

const STUDIO_CSS = `
.studio-full { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; background: var(--white); color: var(--tb-text); }
.studio-top { flex: none; height: 56px; padding: 0 16px; background: var(--white); }
.studio-top input { min-height: 32px !important; padding: 4px 12px !important; border-radius: 10px !important; }
.studio-ic { width: 32px; padding: 0 !important; }
.studio-light { height: 32px; border: 0; padding: 0 12px; cursor: pointer; }
.studio-bar { flex: none; position: relative; gap: 8px; padding: 0 16px 12px; background: var(--white); z-index: 20; }
.studio-pill { cursor: pointer; white-space: nowrap; color: var(--tb-text); }
.studio-pill.on { color: var(--white); }
.studio-pill-n { color: var(--tb-text-3); font-variant-numeric: tabular-nums; }
.studio-pill.on .studio-pill-n { color: inherit; opacity: .7; }
.studio-pill.narrow { display: none; }
.studio-drop { position: absolute; top: calc(100% - 4px); max-width: calc(100vw - 32px); max-height: calc(100vh - 140px); overflow: auto; background: var(--white); border-radius: 16px; box-shadow: var(--tb-shadow-pop), 0 0 0 1px var(--tb-line); }
.studio-props { flex: none; width: 336px; min-height: 0; overflow-y: auto; margin: 0 12px 12px 0; border-radius: 20px; background: var(--tb-block); }
.pp { display: flex; flex-direction: column; }
.pp-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 60px; padding: 16px 20px 8px; background: var(--tb-block); }
.pp-kind { font: var(--tb-title-s); }
.pp-x { display: grid; place-items: center; width: 32px; height: 32px; margin-right: -8px; border: 0; border-radius: 10px; background: none; color: var(--tb-text-2); cursor: pointer; }
.pp-x:hover { background: var(--tb-ctl-bg-hover); color: var(--tb-text); }
.pp-sec { display: flex; flex-direction: column; gap: 8px; padding: 8px 20px 16px; }
.pp-t { font: var(--tb-label); color: var(--tb-text-2); }
.pp-sum { font-weight: 600; color: var(--tb-text); font-variant-numeric: tabular-nums; }
.pp-sec input:not([type=color]), .pp-sec select { height: 40px; background-color: var(--white) !important; }
.pp-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.pp-chip { height: 32px; padding: 0 12px; border: 0; border-radius: var(--tb-r-pill); background: var(--tb-ctl-bg-hover); color: var(--tb-text); font: var(--tb-label); cursor: pointer; }
.pp-chip:hover:not(:disabled):not(.on) { background: var(--cool-300); }
.pp-chip.on { background: var(--cool-900); color: var(--white); }
.pp-chip:disabled { opacity: .5; cursor: default; }
.pp-grid { display: grid; gap: 8px; }
.pp-grid.c2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pp-grid.c3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.pp-grid.c5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.pb { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; padding: 8px 12px; border: 0; border-radius: 12px; background: var(--tb-ctl-bg-hover); color: var(--tb-text); font: var(--tb-label); cursor: pointer; text-align: center; }
.pb:hover:not(:disabled):not(.on):not(.pri):not(.dan) { background: var(--cool-300); }
.pb:disabled { opacity: .4; cursor: default; }
.pb.on { background: var(--cool-900); color: var(--white); }
.pb.wide { width: 100%; }
.pb.pri { background: var(--tb-accent); color: var(--white); }
.pb.pri:hover:not(:disabled) { background: var(--tb-accent-strong); }
.pb.dan { background: none; color: var(--tb-danger-text); }
.pb.dan:hover:not(:disabled) { background: var(--tb-danger-soft); }
.pb.tile { min-height: 48px; padding: 4px; color: var(--tb-text-2); }
.pb.tile.on { color: var(--white); }
.pb-plus { color: var(--tb-text-2); }
.pp-sw { display: grid; align-content: start; gap: 2px; min-width: 0; padding: 0; border: 0; background: none; color: var(--tb-text); font: 400 12px/18px var(--tb-font); text-align: left; cursor: pointer; }
.pp-sw:disabled { cursor: default; }
.pp-sw i { height: 72px; margin-bottom: 6px; border-radius: 12px; box-shadow: inset 0 0 0 1px rgba(18, 22, 28, .08); }
.pp-sw:hover:not(:disabled) i { box-shadow: 0 0 0 2px var(--tb-block), 0 0 0 4px var(--cool-400); }
.pp-sw b { font: 600 13px/20px var(--tb-font); }
.pp-sw span { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; color: var(--tb-text-2); }
.pp-sw small { font-size: 12px; font-variant-numeric: tabular-nums; }
.pp-sw small.off { color: var(--tb-text-3); }
.pp-copy { display: flex; flex-direction: column; gap: 8px; padding: 16px; border-radius: 16px; background: var(--white); }
.pp-copy .pp-chip:not(.on), .pp-copy .pb:not(.pri) { background: var(--tb-ctl-bg); }
.pp-total { display: grid; gap: 2px; padding: 16px; border-radius: 16px; background: var(--white); }
.pp-total b { font: var(--tb-title-xl); font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.pp-rooms { display: grid; margin: 0 -8px; }
.pp-rooms button { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 6px 8px; border: 0; border-radius: 12px; background: none; color: inherit; text-align: left; cursor: pointer; }
.pp-rooms button:hover { background: var(--tb-ctl-bg-hover); }
.pp-rooms i { flex: none; width: 36px; height: 36px; border-radius: 10px; box-shadow: inset 0 0 0 1px rgba(18, 22, 28, .08); }
.pp-rooms .grow { display: grid; }
.pp-rooms b { font: 600 13px/20px var(--tb-font); }
.pp-rooms small { font: var(--tb-caption); color: var(--tb-text-2); }
.pp-rooms .won { font: 500 13px/20px var(--tb-font); font-variant-numeric: tabular-nums; }
.pp-rooms .won.off { font: var(--tb-caption); color: var(--tb-text-3); }
.studio-iso { position: absolute; top: 58px; left: 10px; z-index: 6; display: flex; align-items: center; gap: 12px; padding: 4px 16px 4px 4px; border-radius: 12px; background: var(--white); box-shadow: var(--tb-shadow-pop); font: var(--tb-label); }
.studio-bake { display: flex; align-items: center; gap: 12px; padding: 4px 4px 4px 16px; border-radius: 12px; background: var(--white); font: var(--tb-label); font-variant-numeric: tabular-nums; white-space: nowrap; }
.studio-shot { background: var(--white); white-space: nowrap; }
.studio-shot:hover:not(:disabled) { background: var(--tb-ctl-bg-hover); }
.studio-bake span { min-width: 88px; }
.studio-iso b { font-weight: 600; }
.studio-hint { position: absolute; bottom: 10px; left: 10px; z-index: 6; padding: 6px 12px; border-radius: 8px; background: rgba(18, 22, 28, .7); color: var(--white); font: var(--tb-caption); pointer-events: none; }
.studio-pane { position: absolute; inset: 0; padding: 0 12px 12px 16px; }
.studio-pill:focus-visible { outline: 2px solid var(--tb-accent); outline-offset: 2px; }
.sm-head { position: sticky; top: 0; z-index: 3; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 20px 20px 12px; background: var(--white); }
.sm-head h2 { margin: 0; font: var(--tb-title-s); }
.sm-head p { margin: 4px 0 0; font: 400 13px/20px var(--tb-font); color: var(--tb-text-2); word-break: keep-all; }
.sm-head .pp-x { flex: none; margin-top: -4px; }
.smn .pp-x:hover { background: var(--tb-ctl-bg); }
.sm-body { display: grid; gap: 20px; padding: 4px 20px 20px; }
.sm-body section { display: grid; gap: 8px; }
.smn h3 { margin: 0; font: var(--tb-label); font-weight: 600; color: var(--tb-text); }
.sm-note { margin: 0; font: 400 13px/20px var(--tb-font); color: var(--tb-text-2); word-break: keep-all; }
.sm-empty { margin: 0; padding: 32px 16px; border-radius: 12px; background: var(--tb-block); font: 400 13px/20px var(--tb-font); color: var(--tb-text-2); text-align: center; }
.smn .pb:not(.pri) { background: var(--tb-ctl-bg); }
.smn .pb:not(.pri):hover { background: var(--tb-ctl-bg-hover); }
.smn .pp-chip:not(.on) { background: var(--tb-ctl-bg); }
.sm-host { display: flex; align-items: center; gap: 12px; margin: 0; }
.sm-host span { flex: none; font: var(--tb-label); color: var(--tb-text-2); }
.sm-host select { flex: 1; height: 40px; }
.sm-stick { display: grid; gap: 12px; padding: 4px 20px 12px; }
.sm-furn { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px 12px; padding: 4px 20px 20px; }
.sm-furn button { display: grid; align-content: start; min-width: 0; padding: 0; border: 0; background: none; color: var(--tb-text); text-align: left; cursor: pointer; }
.sm-furn i { display: grid; place-items: center; aspect-ratio: 4 / 3; margin-bottom: 6px; border-radius: 12px; background: var(--tb-block); overflow: hidden; }
.sm-furn img { width: 100%; height: 100%; object-fit: contain; mix-blend-mode: multiply; }
.sm-furn button:hover i { box-shadow: 0 0 0 2px var(--cool-900); }
.sm-furn b, .sm-ops b { font: 600 13px/20px var(--tb-font); }
.sm-furn small, .sm-ops small { font: var(--tb-caption); color: var(--tb-text-2); font-variant-numeric: tabular-nums; }
.sm-ops { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sm-ops button { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 12px; border: 0; border-radius: 12px; background: var(--tb-ctl-bg); color: var(--tb-text); text-align: left; cursor: pointer; }
.sm-ops button:hover { background: var(--tb-ctl-bg-hover); }
.sm-ops svg { flex: none; color: var(--tb-text-2); }
.sm-ops span { display: grid; }
.sq-sum { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0; }
.sq-sum > div { padding: 12px 16px; border-radius: 12px; background: var(--tb-block); }
.sq-sum dt { font: var(--tb-label); color: var(--tb-text-2); }
.sq-sum dd { margin: 2px 0 0; font: var(--tb-title-s); font-variant-numeric: tabular-nums; }
.sq-sum dd small { margin-left: 2px; font: var(--tb-label); }
.sq-sum dd.sub { font: var(--tb-caption); color: var(--tb-text-2); }
.sq-bar { display: flex; align-items: center; gap: 8px; margin-bottom: -12px; }
.sq-bar h3 { flex: 1; }
.sq-t { width: 100%; border-collapse: collapse; font: 400 13px/20px var(--tb-font); }
.sq-t th { height: 36px; padding: 0 8px; border-bottom: 1px solid var(--tb-line); background: none; font: var(--tb-caption); color: var(--tb-text-2); text-align: left; white-space: nowrap; }
.sq-t td { height: 40px; padding: 4px 8px; border: 0; border-bottom: 1px solid var(--tb-line); }
.sq-t .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sq-t tr.go { cursor: pointer; }
.sq-t tr.go:hover td { background: var(--tb-block); }
.sq-t tr.go.on td { background: var(--tb-ctl-bg); }
.sq-t td button { padding: 0; border: 0; background: none; color: inherit; font: 600 13px/20px var(--tb-font); white-space: nowrap; cursor: pointer; }
.sm-shots { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.sm-shots figure { margin: 0; }
.sm-shots img { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 12px; }
.sm-shots figcaption { display: flex; align-items: center; justify-content: space-between; min-height: 32px; font: var(--tb-label); }
.sm-shots .sm-ai { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 6px; background: var(--tb-ctl-bg); font: 600 11px/18px var(--tb-font); vertical-align: 1px; }
.sm-shots .pb { margin-top: 2px; }
.sm-shots .sm-orig { position: relative; display: block; }
.sm-pickbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; font: var(--tb-label); }
.sm-pickbar span { flex: 1; min-width: 80px; }
.sm-shots .sm-pick { display: flex; align-items: center; gap: 6px; min-height: 32px; font: var(--tb-label); }
.sm-shots .sm-pick input { width: 18px; height: 18px; }
.sm-shots .sm-tag { position: absolute; left: 8px; top: 8px; padding: 0 8px; border-radius: 6px; background: rgba(0, 0, 0, 0.6); color: #fff; font: 600 11px/20px var(--tb-font); }
.sm-fail { margin: 6px 0 0; font: var(--tb-caption); color: var(--tb-danger-text, #c0362c); word-break: break-all; }
.sm-share { display: flex; align-items: flex-start; gap: 12px; margin: 0; padding: 16px; border-radius: 12px; background: var(--tb-block); cursor: pointer; }
.sm-share input { flex: none; width: 18px; height: 18px; margin: 1px 0 0; }
.sm-share span { display: grid; }
.sm-share b { font: 600 13px/20px var(--tb-font); }
.sm-share small { font: var(--tb-caption); color: var(--tb-text-2); }
.fp { display: flex; flex-direction: column; width: 100%; max-width: 680px; height: min(calc(100dvh - 48px), 712px); border-radius: 24px; background: var(--white); box-shadow: var(--tb-shadow-pop); overflow: hidden; }
.fp header { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 24px 28px 16px; }
.modal .fp h2 { margin: 0; }
.fp h3 { margin: 0; font: 600 13px/20px var(--tb-font); }
.fp-tabs { flex: none; display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin: 0 28px 20px; padding: 4px; border-radius: 14px; background: var(--tb-ctl-bg); }
.fp-tabs button { display: grid; padding: 10px 16px; border: 0; border-radius: 10px; background: none; color: var(--tb-text-2); text-align: left; cursor: pointer; }
.fp-tabs button.on { background: var(--white); color: var(--tb-text); box-shadow: var(--tb-shadow-lift); }
.fp-tabs b { font: 600 14px/20px var(--tb-font); }
.fp-tabs span { font: var(--tb-caption); color: var(--tb-text-2); word-break: keep-all; }
.fp-body { flex: 1; min-height: 0; display: grid; align-content: start; gap: 24px; padding: 4px 28px 24px; overflow-y: auto; }
.fp-body section { display: grid; gap: 12px; }
.fp .pp-chip:not(.on) { background: var(--tb-ctl-bg); }
.fp-find { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
.fp-find input { width: 220px !important; height: 40px; }
.fp-mats { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 20px 16px; }
.fp-pats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.fp-mats button, .fp-pats button { display: grid; align-content: start; min-width: 0; padding: 0; border: 0; background: none; color: var(--tb-text); text-align: left; cursor: pointer; }
.fp-pats button { font: 500 13px/20px var(--tb-font); }
.fp-pats button.on { font-weight: 600; }
.fp-mats i, .fp-pats i { display: grid; place-items: center; margin-bottom: 8px; border-radius: 12px; box-shadow: inset 0 0 0 1px rgba(18, 22, 28, .12); font: var(--tb-caption); color: var(--tb-text-2); }
.fp-mats i { aspect-ratio: 4 / 3; }
.fp-pats i { height: 72px; }
.fp-mats button:hover:not(.on) i, .fp-pats button:hover:not(.on) i { box-shadow: inset 0 0 0 1px var(--cool-400), 0 0 0 1px var(--cool-400); }
.fp-mats button.on i, .fp-pats button.on i { box-shadow: 0 0 0 2px var(--cool-900); }
.fp-mats b { font: 600 13px/20px var(--tb-font); }
.fp-mats small { font: var(--tb-caption); color: var(--tb-text-2); font-variant-numeric: tabular-nums; }
.fp-colors { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.fp-colors button { width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(18, 22, 28, .16); cursor: pointer; }
.fp-colors button.on { box-shadow: inset 0 0 0 1px rgba(18, 22, 28, .16), 0 0 0 2px var(--white), 0 0 0 4px var(--cool-900); }
.fp-any { position: relative; display: inline-flex; align-items: center; gap: 8px; width: auto; height: 28px; margin: 0; padding: 0 10px 0 6px; border-radius: var(--tb-r-pill); background: var(--tb-ctl-bg); font: var(--tb-label); color: var(--tb-text); cursor: pointer; }
.fp-any.on { box-shadow: 0 0 0 2px var(--cool-900); }
.fp-any input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.fp-any i { width: 18px; height: 18px; border-radius: 50%; background: conic-gradient(#d66, #dc6, #6b6, #6bc, #66c, #c6b, #d66); }
.fp-size { display: flex; align-items: center; gap: 8px; width: auto; white-space: nowrap; margin: 0; font: 600 13px/20px var(--tb-font); color: var(--tb-text); }
.fp-size input { width: 80px !important; height: 40px; margin-left: 4px; }
.fp footer { flex: none; display: flex; align-items: center; gap: 12px; min-height: 80px; padding: 16px 28px; border-top: 1px solid var(--tb-line); }
.fp footer i { flex: none; width: 48px; height: 48px; border-radius: 12px; box-shadow: inset 0 0 0 1px rgba(18, 22, 28, .12); }
.fp footer p { flex: 1; display: grid; min-width: 0; margin: 0; font: 400 13px/20px var(--tb-font); color: var(--tb-text-2); }
.fp footer b { font: 600 14px/20px var(--tb-font); color: var(--tb-text); }
.fp footer span { font-variant-numeric: tabular-nums; }
.fp footer .pb { min-width: 96px; }
@media (max-width: 560px) { .fp-pats { grid-template-columns: repeat(3, minmax(0, 1fr)); } .fp-find input { width: 100% !important; } }
.sm-help { display: grid; margin: 0; }
.sm-help > div { display: grid; grid-template-columns: 104px 1fr; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--tb-line); font: 400 13px/20px var(--tb-font); }
.sm-help > div:last-child { border: 0; }
.sm-help dt { font-weight: 600; }
.sm-help dd { margin: 0; color: var(--tb-text-2); word-break: keep-all; }
@media (max-width: 900px) { .studio-pill.narrow { display: inline-flex; } .studio-props.idle { display: none; } .studio-props { position: absolute; right: 0; top: 100px; bottom: 0; z-index: 5; margin: 0; border-radius: 20px 0 0 20px; box-shadow: var(--tb-shadow-pop); } }
`;

function merge(a: DesignMat[], b: DesignMat[]) {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) m.set(x.id, x);
  return [...m.values()];
}

/** 위 판 너비 */
const DROP_W = 480;

const HELP: [string, [string, string][]][] = [
  [
    '평면도',
    [
      ['고르기', '방 · 가구 · 문 · 창을 누르기'],
      ['옮기기', '가구나 문 · 창을 끌기 (가까운 벽에 붙어요)'],
      ['방 크기', '벽을 끌기'],
      ['방 모양', '고른 방의 꼭짓점을 끌기. 변 가운데 + 를 끌면 꼭짓점이 늘고, 두 번 누르면 지워져요'],
      ['문 · 창 폭', '고른 문 · 창의 양 끝 점을 끌기'],
      ['문 여는 쪽', '문을 두 번 누르기'],
      ['지우기', '고른 뒤 Delete 또는 Backspace'],
      ['되돌리기', '⌘Z (윈도우는 Ctrl+Z)'],
    ],
  ],
  [
    '3D',
    [
      ['둘러보기', '화면을 끌기'],
      ['이동', '화살표나 바닥을 누르기'],
      ['문 여닫기', '방 안에서 문을 누르기'],
      ['방 하나만 보기', '위에서 보기에서 방을 누르기'],
      ['장면 찍기', '위쪽 캡처 버튼. 찍은 것은 캡처 모음에 모여요'],
    ],
  ],
];

/** 문 · 창 종류 그림 (평면도 기호) */
const OP: Record<DesignOpeningKind, string> = {
  door: 'M3 24h5M28 24h5M8 24V6M8 6a20 18 0 0 1 20 18',
  entry: 'M3 24h5M28 24h5M8 24V6M10 24V6M8 6a20 18 0 0 1 20 18',
  double: 'M2 24h4M30 24h4M6 24V12M30 24V12M6 12a12 12 0 0 1 12 12a12 12 0 0 1 12-12',
  sliding: 'M3 18h5M28 18h5M8 16h12M16 20h12',
  folding: 'M3 24h4M29 24h4M7 24l5-10l6 10l5-10l6 10',
  window: 'M3 18h6M27 18h6M9 15h18v6H9zM9 18h18',
  slide: 'M2 18h2M32 18h2M4 14h28v8H4zM4 18h28M18 14v8',
  opening: 'M3 14v8M3 18h7M33 14v8M26 18h7M13 18h2M17 18h2M21 18h2',
};
function OpIcon({ k }: { k: DesignOpeningKind }) {
  return (
    <svg viewBox="0 0 36 30" width={36} height={30} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={OP[k]} />
    </svg>
  );
}

/** 여기서만 쓰는 아이콘 (Tabler) */
const IC = {
  x: 'M18 6L6 18M6 6l12 12',
  undo: 'M9 14L5 10l4-4M5 10h11a4 4 0 1 1 0 8h-1',
  redo: 'M15 14l4-4l-4-4M19 10H8a4 4 0 1 0 0 8h1',
  rot: 'M4.05 11a8 8 0 1 1 .5 4m-.5 5v-5h5',
  flip: 'M12 3v18M16 7v10h5zM8 7v10H3z',
  wall: 'M4 4v16M8 11a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z',
  ud: 'M7 3v18M10 6L7 3L4 6M20 18l-3 3l-3-3M17 21V3',
  lr: 'M21 17H3M6 14l-3 3l3 3M18 4l3 3l-3 3M3 7h18',
  cam: 'M5 7h1a2 2 0 0 0 2-2a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2M9 13a3 3 0 1 0 6 0a3 3 0 0 0-6 0',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  iso: 'M12 4L4 8l8 4l8-4zM4 12l8 4l8-4M4 16l8 4l8-4',
} as const;
function Ic({ n: k }: { n: keyof typeof IC }) {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
      <path d={IC[k]} />
    </svg>
  );
}

/** 마감 견본 카드: 사진(무늬)과 값을 같이 */
function FinishCard({ label, f, mats, disabled, onClick }: { label: string; f: DesignFinish; mats: DesignMat[]; disabled?: boolean; onClick: () => void }) {
  const m = mats.find((x) => x.id === f.materialId);
  const t = m?.photoUrl ?? patternThumb(f.pattern, f.color, f.tile);
  return (
    <button className="pp-sw" disabled={disabled} onClick={onClick} title={m ? matLabel(m) : `${label} 마감 고르기`}>
      <i style={{ background: t ? `center / cover url("${t}")` : f.color }} />
      <b>{label}</b>
      <span>{m ? matLabel(m) : DESIGN_PATTERNS[f.pattern].label}</span>
      <small className={m ? '' : 'off'}>{m ? `${n(m.price)}원/${m.unit}` : '제품 안 고름'}</small>
    </button>
  );
}

/** 이 방 마감을 다른 방에도 (방마다 같은 바닥 · 벽지를 되풀이해 고르지 않게) */
function CopyFinish({ room, rooms, onApply }: { room: DesignRoom; rooms: DesignRoom[]; onApply: (ids: string[], ks: DesignSurface[]) => void }) {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [ks, setKs] = useState<DesignSurface[]>(['floor']);
  const flip = <T,>(a: T[], x: T) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x]);
  if (!open)
    return (
      <button className="pb wide" onClick={() => setOpen(true)}>
        <Icon name="copy" size={16} />
        다른 방에도 같은 마감 넣기
      </button>
    );
  return (
    <div className="pp-copy">
      <div className="pp-t">무엇을</div>
      <div className="pp-chips">
        {DESIGN_SURFACE_KEYS.map((k) => (
          <button key={k} aria-pressed={ks.includes(k)} className={`pp-chip${ks.includes(k) ? ' on' : ''}`} onClick={() => setKs(flip(ks, k))}>
            {DESIGN_SURFACES[k]}
          </button>
        ))}
      </div>
      <div className="pp-t">어느 방에</div>
      <div className="pp-chips">
        {rooms
          .filter((r) => r.id !== room.id)
          .map((r) => (
            <button key={r.id} aria-pressed={ids.includes(r.id)} className={`pp-chip${ids.includes(r.id) ? ' on' : ''}`} onClick={() => setIds(flip(ids, r.id))}>
              {r.name}
            </button>
          ))}
      </div>
      <div className="pp-grid c2">
        <button className="pb" onClick={() => setOpen(false)}>
          취소
        </button>
        <button className="pb pri" disabled={!ids.length || !ks.length} onClick={() => (onApply(ids, ks), setOpen(false))}>
          {ids.length ? `${ids.length}개 방에 넣기` : '방을 골라 주세요'}
        </button>
      </div>
    </div>
  );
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
    <div className="sm-furn">
      {keys.map((k) => {
        const f = DESIGN_FURNITURE[k];
        return (
          <button key={k} type="button" onClick={() => onAdd(k)} title={`${f.label} 놓기`}>
            <i>{imgs[k] && <img src={imgs[k]} alt="" />}</i>
            <b>{f.label}</b>
            <small>
              {f.w / 10} × {f.d / 10} × {f.h / 10}cm
            </small>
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

/** 마감 고르기: '제품'(견적에 들어감)과 '무늬 · 색만'(화면에만)을 나누고, 고른 것과 적용 단추는 아래 한 곳에 */
function FinishPicker({
  surface,
  title,
  current,
  known,
  costOf,
  onClose,
  onLoaded,
  onPick,
}: {
  surface: DesignSurface | 'opening';
  title: string;
  current: DesignFinish;
  known: DesignMat[];
  /** 이 제품으로 하면 드는 금액 */
  costOf: (f: DesignFinish, m: DesignMat) => { won: number; qty: number };
  onClose: () => void;
  onLoaded: (m: DesignMat[]) => void;
  onPick: (f: DesignFinish, m?: DesignMat) => void;
}) {
  const isOpening = surface === 'opening';
  const [all, setAll] = useState<DesignMat[] | null>(null);
  const [tab, setTab] = useState<'mat' | 'look'>('mat');
  const [cat, setCat] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [f, setF] = useState<DesignFinish>(current);
  const [mid, setMid] = useState<string | null>(current.materialId);
  useEffect(() => {
    api<DesignMat[]>('designs/materials')
      .then((ms) => {
        setAll(ms);
        onLoaded(ms);
      })
      .catch((e: Error) => toast(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const mats = all ?? [];
  // 이 면에 쓰는 분류만 앞에. 나머지는 '전체'에서
  const cats = SURFACE_CATS[surface].filter((c) => mats.some((m) => m.category === c));
  const on = cat ?? cats[0] ?? '전체';
  const word = q.trim().toLowerCase();
  const list = mats.filter((m) => (word ? `${m.brand ?? ''} ${m.name} ${m.spec ?? ''}`.toLowerCase().includes(word) : on === '전체' || m.category === on));
  const mat = (all ?? known).find((m) => m.id === mid) ?? null;
  const patOf = (m: DesignMat): DesignPattern => (m.photoUrl ? f.pattern : (CATEGORY_PATTERN[m.category] ?? f.pattern));
  const next: DesignFinish = tab === 'mat' && mat ? { ...f, materialId: mat.id, pattern: patOf(mat) } : { ...f, materialId: null };
  const cost = tab === 'mat' && mat ? costOf(next, mat) : null;
  const thumb = tab === 'mat' && mat?.photoUrl ? mat.photoUrl : patternThumb(next.pattern, f.color, f.tile);
  const colors = (
    <div className="fp-colors">
      {SWATCH.map((c) => (
        <button key={c} type="button" aria-label={`색 ${c}`} aria-pressed={f.color === c} className={f.color === c ? 'on' : ''} onClick={() => setF({ ...f, color: c })} style={{ background: c }} />
      ))}
      <label className={`fp-any${SWATCH.includes(f.color) ? '' : ' on'}`} title="다른 색 고르기">
        <input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} aria-label="다른 색" />
        <i style={{ background: SWATCH.includes(f.color) ? undefined : f.color }} />
        다른 색
      </label>
    </div>
  );
  const size = (label: string) => (
    <label className="fp-size">
      {label}
      <TileInput value={f.tile} onChange={(tile) => setF({ ...f, tile })} />
      cm
    </label>
  );
  return (
    <div className="modal show" style={{ zIndex: 150 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fp" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="pp-x" title="닫기 (Esc)" aria-label="닫기" onClick={onClose}>
            <Ic n="x" />
          </button>
        </header>
        {!isOpening && (
          <div className="fp-tabs" role="group" aria-label="고르는 방법">
            <button type="button" className={tab === 'mat' ? 'on' : ''} aria-pressed={tab === 'mat'} onClick={() => setTab('mat')}>
              <b>제품 고르기</b>
              <span>실제 자재로 정해요. 견적에 들어가요.</span>
            </button>
            <button type="button" className={tab === 'look' ? 'on' : ''} aria-pressed={tab === 'look'} onClick={() => setTab('look')}>
              <b>무늬 · 색만</b>
              <span>분위기만 봐요. 견적에 안 들어가요.</span>
            </button>
          </div>
        )}
        <div className="fp-body">
          {tab === 'mat' ? (
            <>
              <div className="fp-find">
                <div className="pp-chips">
                  {[...cats, '전체'].map((c) => (
                    <button key={c} type="button" className={`pp-chip${on === c && !word ? ' on' : ''}`} aria-pressed={on === c && !word} onClick={() => (setCat(c), setQ(''))}>
                      {c}
                    </button>
                  ))}
                </div>
                <input placeholder="이름 · 브랜드 찾기" value={q} onChange={(e) => setQ(e.target.value)} aria-label="이름 · 브랜드 찾기" />
              </div>
              {!all ? (
                <p className="sm-empty">불러오는 중</p>
              ) : list.length === 0 ? (
                <p className="sm-empty">
                  {word ? '찾는 제품이 없어요.' : '아직 제품이 없어요.'} <Link href="/mat">마감재 라이브러리</Link>에 사진과 단가를 넣으면 여기서 고를 수 있어요.
                </p>
              ) : (
                <div className="fp-mats">
                  {list.map((m) => (
                    <button key={m.id} type="button" className={mid === m.id ? 'on' : ''} aria-pressed={mid === m.id} onClick={() => setMid(m.id)}>
                      <i style={{ background: m.photoUrl ? `center / cover url("${m.photoUrl}")` : 'var(--tb-block)' }}>{!m.photoUrl && '사진 없음'}</i>
                      <b>{matLabel(m)}</b>
                      <small>
                        {m.spec ? `${m.spec} · ` : ''}
                        {n(m.price)}원/{m.unit}
                      </small>
                    </button>
                  ))}
                </div>
              )}
              {mat && !isOpening && (
                <section>
                  {mat.photoUrl ? (
                    size('사진 한 장의 실제 크기')
                  ) : (
                    <>
                      <h3>화면에 보일 색</h3>
                      <p className="sm-note">이 제품은 사진이 없어서 비슷한 색으로 보여 줘요.</p>
                      {colors}
                    </>
                  )}
                </section>
              )}
            </>
          ) : (
            <>
              <section>
                <h3>무늬</h3>
                <div className="fp-pats">
                  {DESIGN_PATTERN_KEYS.map((k) => {
                    const t = patternThumb(k, f.color, DESIGN_PATTERNS[k].tile);
                    return (
                      <button key={k} type="button" className={f.pattern === k ? 'on' : ''} aria-pressed={f.pattern === k} onClick={() => setF({ ...f, pattern: k, tile: DESIGN_PATTERNS[k].tile })}>
                        <i style={{ background: t ? `center / cover url("${t}")` : f.color }} />
                        {DESIGN_PATTERNS[k].label}
                      </button>
                    );
                  })}
                </div>
              </section>
              <section>
                <h3>색</h3>
                {colors}
              </section>
              {f.pattern !== 'plain' && <section>{size(f.pattern === 'tile' ? '타일 한 장 크기' : f.pattern === 'wood' || f.pattern === 'herring' ? '마루판 폭' : '무늬 크기')}</section>}
            </>
          )}
        </div>
        <footer>
          {tab === 'mat' && !mat ? (
            <p>제품을 골라 주세요.</p>
          ) : (
            <>
              {!isOpening && <i style={{ background: thumb ? `center / cover url("${thumb}")` : f.color }} />}
              <p>
                <b>{mat && tab === 'mat' ? matLabel(mat) : DESIGN_PATTERNS[f.pattern].label}</b>
                {cost ? (
                  <span>
                    {cost.qty}
                    {mat!.unit} · {n(cost.won)}원
                  </span>
                ) : (
                  <span>{current.materialId ? '지금 고른 제품은 빠져요 · 견적 0원' : '견적에 안 들어가요'}</span>
                )}
              </p>
            </>
          )}
          {isOpening && current.materialId && (
            <button type="button" className="pb" onClick={() => onPick({ ...f, materialId: null })}>
              제품 빼기
            </button>
          )}
          <button type="button" className="pb pri" disabled={tab === 'mat' && !mat} onClick={() => onPick(next, tab === 'mat' ? (mat ?? undefined) : undefined)}>
            적용
          </button>
        </footer>
      </div>
    </div>
  );
}

/** 무늬 한 장 크기 (cm 로 보이고 mm 로): 치는 동안은 그대로 두고, 떠날 때 3 ~ 300cm 로 맞춘다 */
function TileInput({ value, onChange }: { value: number; onChange: (mm: number) => void }) {
  const [t, setT] = useState(String(value / 10));
  useEffect(() => setT(String(value / 10)), [value]);
  const ok = (x: string) => Number(x) >= 3 && Number(x) <= 300;
  return (
    <input
      value={t}
      inputMode="decimal"
      onChange={(e) => {
        const x = e.target.value.replace(/[^\d.]/g, '');
        setT(x);
        if (ok(x) && !x.endsWith('.')) onChange(Number(x) * 10);
      }}
      onBlur={() => {
        const x = Math.max(3, Math.min(300, Number(t) || value / 10));
        setT(String(x));
        onChange(x * 10);
      }}
    />
  );
}

interface LinesView {
  lines: { space: string; trade: string; name: string; spec: string | null; unit: string; qty: number; price: number; guess: boolean }[];
  noMaterial: number;
  estimates: { id: string; no: string; version: number; title: string; status: string }[];
}

function EstimateDialog({ designId, leadId, last, onClose }: { designId: string; leadId: string; last: DesignEst | null; onClose: () => void }) {
  const [r, setR] = useState<LinesView | null>(null);
  // 이미 넣은 견적이 계약 전이면 그 견적을 먼저 골라 둔다
  const [target, setTarget] = useState(last && last.status !== 'CONTRACTED' ? last.id : '');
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
            <Link className="btn sm acc" href={`/studio/est/${done.estimateId}`} style={{ alignSelf: 'flex-start' }}>
              견적서 열기
            </Link>
          </div>
        ) : !r ? (
          <Empty>불러오는 중</Empty>
        ) : r.lines.length === 0 ? (
          <Empty>마감재를 고른 면 · 문이 없어요. 방을 누르고 바닥 · 벽 · 천장에 마감재 라이브러리 품목을 골라 주세요(무늬 · 색만 고른 면은 견적에 안 들어가요).</Empty>
        ) : (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table className="sq-t" style={{ width: '100%' }}>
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
            {last && (
              <div className="note">
                이 시안은 이미 {last.no} v{last.version} 견적에 넣었어요. 같은 견적에 다시 넣으면 줄이 한 번 더 들어가니, 바뀐 것만 넣으려면 새 견적 버전으로 넣어 비교해 주세요.
              </div>
            )}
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
                {busy ? '넣는 중' : `${r.lines.length}줄 넣기`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** 3D 캡처 한 장 → AI 실사화 (그림 모델이 같은 구도로 실사처럼 다시 그림, 서버가 뒤에서 1~2분) */
function RenderDialog({
  designId,
  shot,
  many,
  status,
  onClose,
  onStarted,
}: {
  designId: string;
  shot: DesignView['shots'][number] | null;
  /** 여러 장 한 번에 (shot 대신) */
  many?: DesignView['shots'];
  status: DesignAiStatus | null;
  onClose: () => void;
  onStarted: () => void;
}) {
  const [style, setStyle] = useState('natural');
  const [note, setNote] = useState('');
  /** 다시 만들 때는 숨겨 둔 원본 3D 캡처에서 */
  const src = shot?.source ?? shot;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** 하루 제한이 없으면 null */
  const left = status ? status.render.left : 0;
  const out = left === 0;
  const over = !!many && left != null && many.length > left;
  const go = async () => {
    if (!shot && !many?.length) return;
    setBusy(true);
    setErr(null);
    try {
      if (many?.length) {
        const r = await api<{ taskIds: string[] }>(`designs/${designId}/render-many`, { body: { shotIds: many.map((x) => x.id), style, note: note.trim() || undefined } });
        toast(r.taskIds.length > 1 ? `${r.taskIds.length}장 실사화를 시작했어요. 두 장씩 차례로 만들어 캡처 자리에 들어가요.` : 'AI 실사화를 시작했어요. 보통 20초쯤 뒤 캡처 자리에 실사 사진이 들어가요.');
      } else if (shot) {
        await api(`designs/${designId}/render`, { body: { shotId: shot.id, style, note: note.trim() || undefined } });
        toast('AI 실사화를 시작했어요. 보통 20초쯤 뒤 캡처 자리에 실사 사진이 들어가요.');
      }
      onStarted();
    } catch (e) {
      setErr((e as Error).message);
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal show" style={{ zIndex: 150, paddingTop: 72 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box col" style={{ gap: 12, width: 'min(560px, 96vw)', maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>AI 실사화</h2>
          <span className="grow" />
          <button className="btn sm ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="xs mut">
          3D 캡처의 구도 · 방 배치 · 마감 색을 그대로 두고 실사처럼 다시 그려요. 다 되면 실사 사진이 이 캡처 자리를 대신하고, 손님 견적 링크에는 &lsquo;AI 예시 이미지&rsquo;로 보여요.
          {src !== shot && ' 원본 3D 캡처로 다시 만들고, 지금 실사 사진은 새 사진으로 바뀌어요.'}
        </div>
        {many ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
            {many.map((x) => (
              <figure key={x.id} style={{ margin: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {x.url && <img src={x.url} alt={x.caption ?? '3D 캡처'} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 8 }} />}
                <figcaption className="xs mut">{x.caption ?? '3D 화면'}</figcaption>
              </figure>
            ))}
          </div>
        ) : (
          src?.url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src.url} alt={src.caption ?? '3D 캡처'} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 12 }} />
          )
        )}
        <div className="xs mut">
          {many ? (many.length > 1 ? `${many.length}장을 같은 분위기로 · 두 장씩 차례로 만들어요` : (many[0]?.caption ?? '3D 화면')) : (src?.caption ?? '3D 화면')} · {left == null ? `회사 전체 오늘 ${status?.render.used ?? 0}장 만듦` : `회사 전체 오늘 ${left}장 남음`}
        </div>
        <div>
          <div className="sm b" style={{ marginBottom: 6 }}>
            분위기
          </div>
          <div className="seg" style={{ flexWrap: 'wrap' }}>
            {(status?.styles ?? []).map((x) => (
              <button key={x.key} type="button" className={style === x.key ? 'on' : ''} onClick={() => setStyle(x.key)}>
                {x.label}
              </button>
            ))}
          </div>
        </div>
        <label className="sm">
          메모 (선택)
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="예: 소파는 베이지 패브릭, 간접조명 넣기" />
        </label>
        {err && <div className="note xs">{err}</div>}
        <div className="row" style={{ gap: 8 }}>
          <span className="grow" />
          <button className="btn acc" disabled={busy || (!shot && !many?.length) || out || over} onClick={() => void go()}>
            {busy ? '보내는 중' : out ? '오늘 횟수를 다 썼어요' : over ? `오늘 ${left}장까지만 돼요` : many ? `${many.length}장 실사화 시작` : 'AI 실사화 시작'}
          </button>
        </div>
      </div>
    </div>
  );
}
