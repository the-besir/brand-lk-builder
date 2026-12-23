/**
 * 3D 상담 스튜디오: 평면(방 사각형 · 가구) 한 장을 mm 단위로 들고, 화면에서 2D 평면 · 3D 로 그린다.
 * 좌표: x 는 오른쪽, y 는 평면 아래쪽(3D 에서는 앞쪽 z). 방 높이 h 는 바닥에서 천장까지.
 * 물량(바닥 · 천장 면적, 벽 면적 = 둘레 × 높이, 둘레)은 문 · 창을 빼지 않은 값이다 — 견적에서 고친다.
 */

export const DESIGN_ROOM_KINDS = {
  living: { label: '거실', floor: '#b98b5e', wall: '#f2efe9' },
  kitchen: { label: '주방', floor: '#b98b5e', wall: '#f4f1ec' },
  bed: { label: '침실', floor: '#c49a6c', wall: '#f2efe9' },
  bath: { label: '욕실', floor: '#bdbab4', wall: '#e8e6e1' },
  entry: { label: '현관', floor: '#9f9b94', wall: '#f2efe9' },
  dress: { label: '드레스룸', floor: '#c49a6c', wall: '#f2efe9' },
  balcony: { label: '발코니', floor: '#b4b0a8', wall: '#ecebe7' },
  etc: { label: '기타', floor: '#c8c2b8', wall: '#f2efe9' },
} as const;
export type DesignRoomKind = keyof typeof DESIGN_ROOM_KINDS;
export const DESIGN_ROOM_KIND_KEYS = Object.keys(DESIGN_ROOM_KINDS) as DesignRoomKind[];

export const DESIGN_SURFACES = { floor: '바닥', wall: '벽', ceiling: '천장' } as const;
export type DesignSurface = keyof typeof DESIGN_SURFACES;
export const DESIGN_SURFACE_KEYS = Object.keys(DESIGN_SURFACES) as DesignSurface[];

/** 가구 · 설비 (상자로 그린다). 크기는 mm, 기본 색 */
export const DESIGN_FURNITURE = {
  sofa: { label: '소파', w: 2200, d: 900, h: 800, color: '#8a8f99' },
  tv: { label: 'TV장', w: 1800, d: 400, h: 500, color: '#6b5a48' },
  table: { label: '식탁', w: 1400, d: 800, h: 750, color: '#9c7a55' },
  bed: { label: '침대', w: 1600, d: 2100, h: 450, color: '#d9d4cc' },
  wardrobe: { label: '붙박이장', w: 1800, d: 600, h: 2300, color: '#e4ddd2' },
  desk: { label: '책상', w: 1200, d: 600, h: 750, color: '#a88a66' },
  sink: { label: '싱크대', w: 2400, d: 600, h: 900, color: '#efefed' },
  island: { label: '아일랜드', w: 1800, d: 900, h: 900, color: '#e9e6e0' },
  fridge: { label: '냉장고', w: 900, d: 900, h: 1800, color: '#c9ccd1' },
  bathtub: { label: '욕조', w: 1500, d: 750, h: 550, color: '#fafafa' },
  shower: { label: '샤워부스', w: 900, d: 900, h: 2000, color: '#cfe0e6' },
  toilet: { label: '양변기', w: 400, d: 700, h: 750, color: '#fafafa' },
  vanity: { label: '세면대', w: 800, d: 500, h: 850, color: '#f3f3f1' },
  shoe: { label: '신발장', w: 1200, d: 350, h: 2300, color: '#e4ddd2' },
} as const;
export type DesignFurnitureKind = keyof typeof DESIGN_FURNITURE;
export const DESIGN_FURNITURE_KEYS = Object.keys(DESIGN_FURNITURE) as DesignFurnitureKind[];

/** 면 마감: 라이브러리 마감재(materialId) 또는 색만 */
export interface DesignFinish {
  materialId: string | null;
  color: string;
}
export interface DesignRoom {
  id: string;
  name: string;
  kind: DesignRoomKind;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  floor: DesignFinish;
  wall: DesignFinish;
  ceiling: DesignFinish;
}
export interface DesignItem {
  id: string;
  kind: DesignFurnitureKind;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  /** 0 또는 90 (도) */
  rot: number;
  color: string;
}
export interface DesignData {
  rooms: DesignRoom[];
  items: DesignItem[];
}

export const DESIGN_MAX_ROOMS = 40;
export const DESIGN_MAX_ITEMS = 200;
export const DESIGN_MAX_SHOTS = 12;
export const DESIGN_DEFAULT_H = 2300;
/** 실크 벽지 한 롤로 바르는 면적(㎡, 5평) */
export const WALLPAPER_ROLL_M2 = 16.5;

const COLOR = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, min: number, max: number, dflt: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : dflt;
  return Math.min(max, Math.max(min, n));
};
const str = (v: unknown, max: number, dflt: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : dflt);
const ID = /^[a-zA-Z0-9_-]{1,40}$/;

function cleanFinish(v: unknown, color: string): DesignFinish {
  const f = (v ?? {}) as Partial<DesignFinish>;
  return {
    materialId: typeof f.materialId === 'string' && f.materialId.length <= 40 ? f.materialId : null,
    color: typeof f.color === 'string' && COLOR.test(f.color) ? f.color.toLowerCase() : color,
  };
}

/** 받은 평면을 믿지 않고 다듬는다: 개수 · 크기 · 색 · id 를 정해진 범위로, 모르는 칸은 버린다 */
export function cleanDesign(v: unknown): DesignData {
  const d = (v ?? {}) as { rooms?: unknown; items?: unknown };
  const seen = new Set<string>();
  const id = (x: unknown, i: number, p: string) => {
    let s = typeof x === 'string' && ID.test(x) ? x : `${p}${i + 1}`;
    while (seen.has(s)) s += 'x';
    seen.add(s);
    return s;
  };
  const rooms = (Array.isArray(d.rooms) ? d.rooms : []).slice(0, DESIGN_MAX_ROOMS).map((r0, i): DesignRoom => {
    const r = (r0 ?? {}) as Partial<DesignRoom>;
    const kind: DesignRoomKind = DESIGN_ROOM_KIND_KEYS.includes(r.kind as DesignRoomKind) ? (r.kind as DesignRoomKind) : 'etc';
    const k = DESIGN_ROOM_KINDS[kind];
    return {
      id: id(r.id, i, 'r'),
      name: str(r.name, 20, k.label),
      kind,
      x: num(r.x, -50_000, 50_000, 0),
      y: num(r.y, -50_000, 50_000, 0),
      w: num(r.w, 300, 30_000, 3000),
      d: num(r.d, 300, 30_000, 3000),
      h: num(r.h, 1800, 6000, DESIGN_DEFAULT_H),
      floor: cleanFinish(r.floor, k.floor),
      wall: cleanFinish(r.wall, k.wall),
      ceiling: cleanFinish(r.ceiling, '#ffffff'),
    };
  });
  const items = (Array.isArray(d.items) ? d.items : []).slice(0, DESIGN_MAX_ITEMS).flatMap((t0, i): DesignItem[] => {
    const t = (t0 ?? {}) as Partial<DesignItem>;
    if (!DESIGN_FURNITURE_KEYS.includes(t.kind as DesignFurnitureKind)) return [];
    const f = DESIGN_FURNITURE[t.kind as DesignFurnitureKind];
    return [
      {
        id: id(t.id, i, 'f'),
        kind: t.kind as DesignFurnitureKind,
        x: num(t.x, -50_000, 50_000, 0),
        y: num(t.y, -50_000, 50_000, 0),
        w: num(t.w, 100, 10_000, f.w),
        d: num(t.d, 100, 10_000, f.d),
        h: num(t.h, 50, 4000, f.h),
        rot: t.rot === 90 ? 90 : 0,
        color: typeof t.color === 'string' && COLOR.test(t.color) ? t.color.toLowerCase() : f.color,
      },
    ];
  });
  return { rooms, items };
}

/** 방 하나의 물량 (㎡ · m, 소수 둘째 자리) */
export function roomQty(r: Pick<DesignRoom, 'w' | 'd' | 'h'>) {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const floor = (r.w * r.d) / 1e6;
  const perimeter = (2 * (r.w + r.d)) / 1000;
  return { floorM2: r2(floor), ceilingM2: r2(floor), wallM2: r2((perimeter * r.h) / 1000), perimeterM: r2(perimeter), pyeong: r2(floor / 3.3058) };
}

export function designQty(d: DesignData) {
  const rooms = d.rooms.map((r) => ({ id: r.id, name: r.name, kind: r.kind, ...roomQty(r) }));
  const sum = (k: 'floorM2' | 'wallM2' | 'perimeterM') => Math.round(rooms.reduce((a, r) => a + r[k], 0) * 100) / 100;
  // 발코니는 서비스 면적이라 '집 면적'에서 뺀다
  const inner = rooms.filter((r) => r.kind !== 'balcony').reduce((a, r) => a + r.floorM2, 0);
  return {
    rooms,
    floorM2: sum('floorM2'),
    wallM2: sum('wallM2'),
    perimeterM: sum('perimeterM'),
    innerM2: Math.round(inner * 100) / 100,
    innerPyeong: Math.round((inner / 3.3058) * 10) / 10,
  };
}

/**
 * 마감재 단위로 수량 잡기. 면적 단위(㎡ · 평)는 그 면 면적, m 는 둘레, 롤은 벽지 한 롤 16.5㎡ 로 올림.
 * 그 밖의 단위(개 · 박스 · 식 …)는 1 로 두고 guess 로 표시한다(견적에서 직접 고친다).
 */
export function qtyFor(unit: string, surface: DesignSurface, r: Pick<DesignRoom, 'w' | 'd' | 'h'>): { qty: number; guess: boolean } {
  const q = roomQty(r);
  const area = surface === 'wall' ? q.wallM2 : surface === 'floor' ? q.floorM2 : q.ceilingM2;
  const up1 = (v: number) => Math.ceil(v * 10 - 1e-9) / 10;
  const u = unit.trim().toLowerCase();
  if (['㎡', 'm2', 'm²', '제곱미터'].includes(u)) return { qty: up1(area), guess: false };
  if (u === '평') return { qty: up1(area / 3.3058), guess: false };
  if (u === 'm' || u === '미터') return { qty: up1(q.perimeterM), guess: false };
  if (u === '롤') return { qty: Math.max(1, Math.ceil(area / WALLPAPER_ROLL_M2 - 1e-9)), guess: false };
  return { qty: 1, guess: true };
}

export interface DesignMaterial {
  id: string;
  category: string;
  brand: string | null;
  name: string;
  spec: string | null;
  unit: string;
  price: number;
}
export interface DesignLine {
  space: string;
  trade: string;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  price: number;
  materialId: string;
  surface: DesignSurface;
  guess: boolean;
}

/** 방마다 마감재를 고른 면을 견적 줄로. 공종은 마감재 분류에서(trade), 공간은 방 이름 */
export function designLines(d: DesignData, mats: DesignMaterial[], trade: (category: string) => string): DesignLine[] {
  const byId = new Map(mats.map((m) => [m.id, m]));
  return d.rooms.flatMap((r) =>
    DESIGN_SURFACE_KEYS.flatMap((s): DesignLine[] => {
      const m = r[s].materialId ? byId.get(r[s].materialId!) : undefined;
      if (!m) return [];
      const q = qtyFor(m.unit, s, r);
      return [
        {
          space: r.name.slice(0, 30),
          trade: trade(m.category),
          name: [m.brand, m.name].filter(Boolean).join(' ').slice(0, 100),
          spec: [DESIGN_SURFACES[s], m.spec].filter(Boolean).join(' · ').slice(0, 100),
          unit: m.unit.slice(0, 10),
          qty: q.qty,
          price: m.price,
          materialId: m.id,
          surface: s,
          guess: q.guess,
        },
      ];
    }),
  );
}

type RoomSeed = [name: string, kind: DesignRoomKind, x: number, y: number, w: number, d: number];
const P32: RoomSeed[] = [
  ['발코니', 'balcony', 0, -1500, 11300, 1500],
  ['작은방1', 'bed', 0, 0, 3300, 3000],
  ['거실', 'living', 3300, 0, 4200, 5000],
  ['안방', 'bed', 7500, 0, 3800, 4200],
  ['작은방2', 'bed', 0, 3000, 3300, 2800],
  ['욕실1', 'bath', 7500, 4200, 2000, 2200],
  ['드레스룸', 'dress', 9500, 4200, 1800, 2200],
  ['주방', 'kitchen', 3300, 5000, 4200, 3000],
  ['욕실2', 'bath', 0, 5800, 1500, 2200],
  ['현관', 'entry', 1500, 5800, 1800, 2200],
];
const P24: RoomSeed[] = [
  ['발코니', 'balcony', 0, -1300, 9800, 1300],
  ['작은방1', 'bed', 0, 0, 2800, 2800],
  ['거실', 'living', 2800, 0, 3600, 4200],
  ['안방', 'bed', 6400, 0, 3400, 3600],
  ['작은방2', 'bed', 0, 2800, 2800, 2600],
  ['주방', 'kitchen', 2800, 4200, 3600, 2600],
  ['욕실1', 'bath', 6400, 3600, 2000, 2200],
  ['현관', 'entry', 8400, 3600, 1400, 2200],
];
const scaled = (s: RoomSeed[], k: number): RoomSeed[] =>
  s.map(([n, kind, x, y, w, d]) => [n, kind, Math.round((x * k) / 100) * 100, Math.round((y * k) / 100) * 100, Math.round((w * k) / 100) * 100, Math.round((d * k) / 100) * 100]);

export const DESIGN_PRESETS = {
  p24: { label: '24평 (전용 59㎡)', rooms: P24 },
  p32: { label: '32평 (전용 84㎡)', rooms: P32 },
  p45: { label: '45평 (전용 114㎡)', rooms: scaled(P32, 1.17) },
  empty: { label: '빈 도면', rooms: [] as RoomSeed[] },
} as const;
export type DesignPreset = keyof typeof DESIGN_PRESETS;
export const DESIGN_PRESET_KEYS = Object.keys(DESIGN_PRESETS) as DesignPreset[];

/** 문의 평형에 가까운 기본 배치 */
export const presetForPyeong = (p: number | null | undefined): DesignPreset => (!p ? 'p32' : p < 28 ? 'p24' : p < 39 ? 'p32' : 'p45');

export function presetDesign(key: DesignPreset): DesignData {
  return cleanDesign({
    rooms: DESIGN_PRESETS[key].rooms.map(([name, kind, x, y, w, d], i) => ({ id: `r${i + 1}`, name, kind, x, y, w, d, h: kind === 'balcony' ? 2300 : DESIGN_DEFAULT_H })),
    items: [],
  });
}
