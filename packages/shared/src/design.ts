/**
 * 3D 상담 스튜디오: 평면(방 다각형 · 문 · 창 · 가구) 한 장을 mm 단위로 들고, 화면에서 2D 평면 · 3D 로 그린다.
 * 좌표: x 는 오른쪽, y 는 평면 아래쪽(3D 에서는 앞쪽 z). 방 높이 h 는 바닥에서 천장까지.
 * 방은 꼭짓점 목록(pts, 시계 방향)이고 x · y · w · d 는 둘러싼 사각형(계산값)이다.
 * 문 · 창(openings)은 벽 위의 한 점(가운데) + 폭으로 두고, 가까운 벽(방의 변)에 붙는다 — 붙은 방끼리는 같은 문을 함께 쓴다.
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

/** 3D 무늬 (사진이 없을 때 그려서 입힌다). tile 은 한 장(판 · 타일) 크기 mm */
export const DESIGN_PATTERNS = {
  plain: { label: '무늬 없음', tile: 600 },
  wood: { label: '원목 마루', tile: 180 },
  herring: { label: '헤링본', tile: 90 },
  tile: { label: '타일', tile: 600 },
  marble: { label: '대리석', tile: 1200 },
  concrete: { label: '콘크리트 · 노출', tile: 1200 },
  paper: { label: '벽지', tile: 1000 },
  stripe: { label: '줄무늬 벽지', tile: 400 },
} as const;
export type DesignPattern = keyof typeof DESIGN_PATTERNS;
export const DESIGN_PATTERN_KEYS = Object.keys(DESIGN_PATTERNS) as DesignPattern[];

/** 마감재 분류 → 기본 무늬 (사진이 없는 품목) */
export const CATEGORY_PATTERN: Record<string, DesignPattern> = { 바닥: 'wood', '벽 · 도배': 'paper', 타일: 'tile' };

export const DESIGN_OPENINGS = {
  door: { label: '문', w: 900, h: 2100, sill: 0 },
  entry: { label: '현관문', w: 1000, h: 2100, sill: 0 },
  double: { label: '양쪽 여닫이 문', w: 1600, h: 2100, sill: 0 },
  sliding: { label: '미닫이 문', w: 900, h: 2100, sill: 0 },
  folding: { label: '폴딩 도어', w: 2400, h: 2100, sill: 0 },
  window: { label: '창', w: 1500, h: 1200, sill: 900 },
  slide: { label: '큰 창 · 발코니 문', w: 2400, h: 2100, sill: 0 },
  opening: { label: '뚫린 곳', w: 1200, h: 2100, sill: 0 },
} as const;
export type DesignOpeningKind = keyof typeof DESIGN_OPENINGS;
export const DESIGN_OPENING_KEYS = Object.keys(DESIGN_OPENINGS) as DesignOpeningKind[];
/** 문 종류 (물량의 '문' 개수 · 평면도 문 그림 · 3D 문짝) */
export const DESIGN_DOOR_KINDS: DesignOpeningKind[] = ['door', 'entry', 'double', 'sliding', 'folding'];
export const isDoorKind = (k: DesignOpeningKind) => DESIGN_DOOR_KINDS.includes(k);

/** 가구 목록 묶음 (3D 스튜디오 가구 카드 탭) */
export const DESIGN_FURNITURE_GROUPS = ['맞춤가구', '주방', '가전', '가구', '소품 · 조명', '욕실 · 설비'] as const;
export type DesignFurnitureGroup = (typeof DESIGN_FURNITURE_GROUPS)[number];

/**
 * 가구 · 설비. 크기는 mm(폭 w · 깊이 d · 높이 h), 기본 색. 3D 는 부품(옆판 · 문짝 · 서랍 · 손잡이 · 쿠션 · 다리 …)을 조립해 그린다.
 * wall: 놓을 때 등을 가까운 벽에 붙인다. lift: 바닥에서 띄우는 높이(상부장).
 * 앞면은 rot 0 일 때 평면 아래쪽(+y)을 본다.
 */
export const DESIGN_FURNITURE = {
  wardrobe: { label: '붙박이장', group: '맞춤가구', w: 1800, d: 600, h: 2300, color: '#ece7de', wall: true, lift: 0 },
  shelf: { label: '선반장', group: '맞춤가구', w: 900, d: 400, h: 2300, color: '#ece7de', wall: true, lift: 0 },
  drawer: { label: '서랍장', group: '맞춤가구', w: 900, d: 500, h: 1100, color: '#ece7de', wall: true, lift: 0 },
  lowshelf: { label: '낮은 책장', group: '맞춤가구', w: 1200, d: 350, h: 750, color: '#ece7de', wall: true, lift: 0 },
  desk: { label: '책상', group: '맞춤가구', w: 1200, d: 600, h: 750, color: '#d9c4a3', wall: true, lift: 0 },
  shoe: { label: '신발장', group: '맞춤가구', w: 1200, d: 350, h: 2300, color: '#ece7de', wall: true, lift: 0 },
  tv: { label: 'TV장', group: '맞춤가구', w: 1800, d: 400, h: 450, color: '#b48a62', wall: true, lift: 0 },
  pantry: { label: '키큰장 · 팬트리', group: '맞춤가구', w: 600, d: 600, h: 2300, color: '#ece7de', wall: true, lift: 0 },
  wallshelf: { label: '벽 선반', group: '맞춤가구', w: 900, d: 250, h: 50, color: '#b48a62', wall: true, lift: 1300 },
  sink: { label: '싱크대', group: '주방', w: 2400, d: 600, h: 900, color: '#f1efeb', wall: true, lift: 0 },
  upper: { label: '상부장', group: '주방', w: 2400, d: 350, h: 750, color: '#f1efeb', wall: true, lift: 1450 },
  island: { label: '아일랜드', group: '주방', w: 1800, d: 900, h: 900, color: '#e9e6e0', wall: false, lift: 0 },
  oventall: { label: '오븐 키큰장', group: '주방', w: 600, d: 600, h: 2300, color: '#f1efeb', wall: true, lift: 0 },
  dishwasher: { label: '식기세척기', group: '주방', w: 600, d: 600, h: 850, color: '#f1efeb', wall: true, lift: 0 },
  fridge: { label: '양문형 냉장고', group: '가전', w: 900, d: 900, h: 1850, color: '#d4d7dc', wall: true, lift: 0 },
  kfridge: { label: '김치냉장고', group: '가전', w: 800, d: 800, h: 1850, color: '#e4e1dc', wall: true, lift: 0 },
  washer: { label: '드럼세탁기', group: '가전', w: 700, d: 800, h: 990, color: '#eceef0', wall: true, lift: 0 },
  dryer: { label: '건조기', group: '가전', w: 700, d: 800, h: 990, color: '#eceef0', wall: true, lift: 0 },
  washtower: { label: '세탁 · 건조 타워', group: '가전', w: 700, d: 830, h: 1890, color: '#e9e7e3', wall: true, lift: 0 },
  styler: { label: '의류관리기', group: '가전', w: 450, d: 600, h: 1850, color: '#4a4d52', wall: true, lift: 0 },
  standac: { label: '스탠드 에어컨', group: '가전', w: 400, d: 400, h: 1850, color: '#f4f4f2', wall: true, lift: 0 },
  wallac: { label: '벽걸이 에어컨', group: '가전', w: 900, d: 250, h: 300, color: '#f4f4f2', wall: true, lift: 1950 },
  walltv: { label: '벽걸이 TV', group: '가전', w: 1450, d: 50, h: 830, color: '#1a1b1d', wall: true, lift: 900 },
  purifier: { label: '공기청정기', group: '가전', w: 350, d: 350, h: 750, color: '#f4f4f2', wall: false, lift: 0 },
  sofa: { label: '소파', group: '가구', w: 2200, d: 900, h: 800, color: '#a7a39b', wall: true, lift: 0 },
  lsofa: { label: '코너 소파', group: '가구', w: 2700, d: 1700, h: 800, color: '#a7a39b', wall: true, lift: 0 },
  armchair: { label: '1인 소파', group: '가구', w: 850, d: 850, h: 800, color: '#b9ad9c', wall: false, lift: 0 },
  coffee: { label: '거실 테이블', group: '가구', w: 1200, d: 600, h: 400, color: '#a9805a', wall: false, lift: 0 },
  sidetable: { label: '사이드 테이블', group: '가구', w: 500, d: 500, h: 550, color: '#a9805a', wall: false, lift: 0 },
  table: { label: '식탁', group: '가구', w: 1400, d: 800, h: 750, color: '#a9805a', wall: false, lift: 0 },
  roundtable: { label: '원형 식탁', group: '가구', w: 1000, d: 1000, h: 750, color: '#a9805a', wall: false, lift: 0 },
  chair: { label: '의자', group: '가구', w: 450, d: 500, h: 820, color: '#a9805a', wall: false, lift: 0 },
  bench: { label: '벤치', group: '가구', w: 1200, d: 400, h: 450, color: '#a9805a', wall: false, lift: 0 },
  stool: { label: '스툴', group: '가구', w: 400, d: 400, h: 450, color: '#b48a62', wall: false, lift: 0 },
  bed: { label: '퀸 침대', group: '가구', w: 1600, d: 2100, h: 450, color: '#cdbfae', wall: true, lift: 0 },
  bedk: { label: '킹 침대', group: '가구', w: 1800, d: 2100, h: 450, color: '#cdbfae', wall: true, lift: 0 },
  beds: { label: '싱글 침대', group: '가구', w: 1100, d: 2100, h: 450, color: '#cdbfae', wall: true, lift: 0 },
  dresser: { label: '화장대', group: '가구', w: 1000, d: 450, h: 750, color: '#ece7de', wall: true, lift: 0 },
  nightstand: { label: '협탁', group: '가구', w: 450, d: 400, h: 500, color: '#b48a62', wall: true, lift: 0 },
  rug: { label: '러그', group: '소품 · 조명', w: 2000, d: 1400, h: 50, color: '#cfc6b8', wall: false, lift: 0 },
  plant: { label: '화분', group: '소품 · 조명', w: 450, d: 450, h: 1200, color: '#e9e4dc', wall: false, lift: 0 },
  floorlamp: { label: '장스탠드', group: '소품 · 조명', w: 400, d: 400, h: 1600, color: '#2b2b2d', wall: false, lift: 0 },
  pendant: { label: '펜던트 조명', group: '소품 · 조명', w: 350, d: 350, h: 400, color: '#2b2b2d', wall: false, lift: 1850 },
  curtain: { label: '커튼', group: '소품 · 조명', w: 2400, d: 150, h: 2300, color: '#ece6dc', wall: true, lift: 0 },
  mirror: { label: '전신 거울', group: '소품 · 조명', w: 600, d: 50, h: 1700, color: '#b48a62', wall: true, lift: 0 },
  bathtub: { label: '욕조', group: '욕실 · 설비', w: 1500, d: 750, h: 550, color: '#fafafa', wall: true, lift: 0 },
  shower: { label: '샤워부스', group: '욕실 · 설비', w: 900, d: 900, h: 2000, color: '#cfe0e6', wall: true, lift: 0 },
  toilet: { label: '양변기', group: '욕실 · 설비', w: 400, d: 700, h: 750, color: '#fafafa', wall: true, lift: 0 },
  vanity: { label: '세면대', group: '욕실 · 설비', w: 800, d: 500, h: 850, color: '#f3f3f1', wall: true, lift: 0 },
  mirrorcab: { label: '욕실 거울장', group: '욕실 · 설비', w: 600, d: 150, h: 700, color: '#f3f3f1', wall: true, lift: 1150 },
} as const satisfies Record<string, { label: string; group: DesignFurnitureGroup; w: number; d: number; h: number; color: string; wall: boolean; lift: number }>;
export type DesignFurnitureKind = keyof typeof DESIGN_FURNITURE;
export const DESIGN_FURNITURE_KEYS = Object.keys(DESIGN_FURNITURE) as DesignFurnitureKind[];

export type Pt = [number, number];

/** 면 마감: 라이브러리 마감재(materialId, 사진이 있으면 그 무늬) 또는 색 + 무늬 */
export interface DesignFinish {
  materialId: string | null;
  color: string;
  pattern: DesignPattern;
  /** 무늬 한 장 크기 mm */
  tile: number;
}
export interface DesignRoom {
  id: string;
  name: string;
  kind: DesignRoomKind;
  /** 꼭짓점 (시계 방향, 화면 기준) */
  pts: Pt[];
  /** 둘러싼 사각형 (pts 에서 계산) */
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  floor: DesignFinish;
  wall: DesignFinish;
  ceiling: DesignFinish;
}
export interface DesignOpening {
  id: string;
  kind: DesignOpeningKind;
  /** 가운데 점 */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 바닥에서 아래턱까지 */
  sill: number;
  /** 문 · 창 제품 (도어 · 창호 마감재) */
  materialId: string | null;
  /** 문: 열리는 쪽을 벽 반대편으로 (방 안 ↔ 밖) */
  swing?: boolean;
  /** 문: 경첩을 반대 끝으로 (왼쪽 ↔ 오른쪽) */
  hinge?: boolean;
}
export interface DesignItem {
  id: string;
  kind: DesignFurnitureKind;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  /** 0 · 90 · 180 · 270 (도, 평면에서 시계 방향). x · y 는 돌린 뒤 차지하는 사각형의 왼쪽 위 */
  rot: number;
  /** 좌우 반전 (문 · 서랍 위치가 반대로) */
  flip: boolean;
  color: string;
  /** 몸통 무늬 (원목 등). plain 이면 색만 */
  pattern: DesignPattern;
}
export interface DesignData {
  rooms: DesignRoom[];
  openings: DesignOpening[];
  items: DesignItem[];
}

export const DESIGN_MAX_ROOMS = 40;
export const DESIGN_MAX_PTS = 40;
export const DESIGN_MAX_OPENINGS = 120;
export const DESIGN_MAX_ITEMS = 200;
export const DESIGN_MAX_SHOTS = 12;
export const DESIGN_DEFAULT_H = 2300;
/** 실크 벽지 한 롤로 바르는 면적(㎡, 5평) */
export const WALLPAPER_ROLL_M2 = 16.5;
/** 문 · 창이 벽(변)에 붙었다고 보는 거리 mm */
export const OPENING_SNAP = 200;

// ───────────────────────── 기하

export function polyArea(pts: Pt[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}
export const polyPerimeter = (pts: Pt[]) => pts.reduce((s, p, i) => s + Math.hypot(pts[(i + 1) % pts.length][0] - p[0], pts[(i + 1) % pts.length][1] - p[1]), 0);
export function bbox(pts: Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, d: Math.max(...ys) - y };
}
export const rectPts = (x: number, y: number, w: number, d: number): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + d],
  [x, y + d],
];
/** 점이 다각형 안인지 */
export function inPoly([x, y]: Pt, pts: Pt[]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** 라벨 자리: 무게중심이 밖이면 꼭짓점 평균, 그래도 밖이면 가장 큰 사각 칸 가운데 */
export function labelPoint(pts: Pt[]): Pt {
  const a = polyArea(pts);
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  const c: Pt = a ? [cx / (6 * a), cy / (6 * a)] : pts[0];
  if (inPoly(c, pts)) return c;
  const b = bbox(pts);
  for (const fy of [0.5, 0.25, 0.75])
    for (const fx of [0.5, 0.25, 0.75]) {
      const p: Pt = [b.x + b.w * fx, b.y + b.d * fy];
      if (inPoly(p, pts)) return p;
    }
  return c;
}

/** 점에서 선분까지: 거리, 선분 위 위치(0~길이), 길이 */
export function projectOnSeg([px, py]: Pt, [ax, ay]: Pt, [bx, by]: Pt) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const t = Math.max(0, Math.min(len, ((px - ax) * dx + (py - ay) * dy) / len));
  const qx = ax + (dx * t) / len;
  const qy = ay + (dy * t) / len;
  return { dist: Math.hypot(px - qx, py - qy), t, len, q: [qx, qy] as Pt };
}

/** 문 · 창이 이 방의 어느 변에 붙었는지 (없으면 null) */
export function openingOnRoom(o: Pick<DesignOpening, 'x' | 'y' | 'w'>, r: Pick<DesignRoom, 'pts'>) {
  let best: { edge: number; t: number; len: number; dist: number } | null = null;
  r.pts.forEach((a, i) => {
    const p = projectOnSeg([o.x, o.y], a, r.pts[(i + 1) % r.pts.length]);
    if (p.dist <= OPENING_SNAP && p.t > 50 && p.t < p.len - 50 && (!best || p.dist < best.dist)) best = { edge: i, t: p.t, len: p.len, dist: p.dist };
  });
  return best as { edge: number; t: number; len: number; dist: number } | null;
}

/** 가장 가까운 벽(어느 방의 변이든) 위로 점을 옮긴다 — 문 · 창을 끌 때 */
export function snapToWall(p: Pt, rooms: Pick<DesignRoom, 'pts'>[]): Pt | null {
  let best: { d: number; q: Pt } | null = null;
  for (const r of rooms)
    r.pts.forEach((a, i) => {
      const s = projectOnSeg(p, a, r.pts[(i + 1) % r.pts.length]);
      if (!best || s.dist < best.d) best = { d: s.dist, q: s.q };
    });
  const b = best as { d: number; q: Pt } | null;
  return b && b.d < 1500 ? [Math.round(b.q[0]), Math.round(b.q[1])] : null;
}

// ───────────────────────── 다듬기

const COLOR = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, min: number, max: number, dflt: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : dflt;
  return Math.min(max, Math.max(min, n));
};
const str = (v: unknown, max: number, dflt: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : dflt);
const ID = /^[a-zA-Z0-9_-]{1,40}$/;
const C = 50_000;

/** 방 종류 · 면에 맞는 기본 마감 */
export function defaultFinish(kind: DesignRoomKind, s: DesignSurface): DesignFinish {
  const k = DESIGN_ROOM_KINDS[kind];
  const wet = kind === 'bath';
  const stone = kind === 'bath' || kind === 'entry' || kind === 'balcony';
  if (s === 'floor') return { materialId: null, color: k.floor, pattern: stone ? 'tile' : 'wood', tile: stone ? (wet ? 300 : 600) : 180 };
  if (s === 'wall') return { materialId: null, color: k.wall, pattern: wet ? 'tile' : 'paper', tile: wet ? 300 : 1000 };
  return { materialId: null, color: '#ffffff', pattern: 'plain', tile: 600 };
}

function cleanFinish(v: unknown, dflt: DesignFinish): DesignFinish {
  const f = (v ?? {}) as Partial<DesignFinish>;
  return {
    materialId: typeof f.materialId === 'string' && f.materialId.length <= 40 ? f.materialId : null,
    color: typeof f.color === 'string' && COLOR.test(f.color) ? f.color.toLowerCase() : dflt.color,
    pattern: DESIGN_PATTERN_KEYS.includes(f.pattern as DesignPattern) ? (f.pattern as DesignPattern) : dflt.pattern,
    tile: num(f.tile, 30, 3000, dflt.tile),
  };
}

function cleanPts(v: unknown): Pt[] | null {
  if (!Array.isArray(v)) return null;
  const out: Pt[] = [];
  for (const p of v.slice(0, DESIGN_MAX_PTS)) {
    if (!Array.isArray(p) || p.length < 2) return null;
    const q: Pt = [num(p[0], -C, C, NaN), num(p[1], -C, C, NaN)];
    if (!Number.isFinite(q[0]) || !Number.isFinite(q[1])) return null;
    const last = out[out.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
  }
  if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  if (out.length < 3 || Math.abs(polyArea(out)) < 90_000) return null; // 0.09㎡ 미만은 버린다
  // 화면 기준 시계 방향(넓이 양수)으로
  return polyArea(out) < 0 ? out.reverse() : out;
}

/** 받은 평면을 믿지 않고 다듬는다: 개수 · 크기 · 색 · id 를 정해진 범위로, 모르는 칸은 버린다. 예전 사각형(x · y · w · d) 방은 꼭짓점으로 바꾼다 */
export function cleanDesign(v: unknown): DesignData {
  const d = (v ?? {}) as { rooms?: unknown; items?: unknown; openings?: unknown };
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
    const pts =
      cleanPts(r.pts) ??
      rectPts(num(r.x, -C, C, 0), num(r.y, -C, C, 0), num(r.w, 300, 30_000, 3000), num(r.d, 300, 30_000, 3000));
    return {
      id: id(r.id, i, 'r'),
      name: str(r.name, 20, DESIGN_ROOM_KINDS[kind].label),
      kind,
      pts,
      ...bbox(pts),
      h: num(r.h, 1800, 6000, DESIGN_DEFAULT_H),
      floor: cleanFinish(r.floor, defaultFinish(kind, 'floor')),
      wall: cleanFinish(r.wall, defaultFinish(kind, 'wall')),
      ceiling: cleanFinish(r.ceiling, defaultFinish(kind, 'ceiling')),
    };
  });
  const openings = (Array.isArray(d.openings) ? d.openings : []).slice(0, DESIGN_MAX_OPENINGS).flatMap((o0, i): DesignOpening[] => {
    const o = (o0 ?? {}) as Partial<DesignOpening>;
    if (!DESIGN_OPENING_KEYS.includes(o.kind as DesignOpeningKind)) return [];
    const k = DESIGN_OPENINGS[o.kind as DesignOpeningKind];
    return [
      {
        id: id(o.id, i, 'o'),
        kind: o.kind as DesignOpeningKind,
        x: num(o.x, -C, C, 0),
        y: num(o.y, -C, C, 0),
        w: num(o.w, 300, 8000, k.w),
        h: num(o.h, 300, 3000, k.h),
        sill: num(o.sill, 0, 2000, k.sill),
        materialId: typeof o.materialId === 'string' && o.materialId.length <= 40 ? o.materialId : null,
        ...(o.swing === true ? { swing: true } : {}),
        ...(o.hinge === true ? { hinge: true } : {}),
      },
    ];
  });
  const items = (Array.isArray(d.items) ? d.items : []).slice(0, DESIGN_MAX_ITEMS).flatMap((t0, i): DesignItem[] => {
    const t = (t0 ?? {}) as Partial<DesignItem>;
    if (!DESIGN_FURNITURE_KEYS.includes(t.kind as DesignFurnitureKind)) return [];
    const f = DESIGN_FURNITURE[t.kind as DesignFurnitureKind];
    return [
      {
        id: id(t.id, i, 'f'),
        kind: t.kind as DesignFurnitureKind,
        x: num(t.x, -C, C, 0),
        y: num(t.y, -C, C, 0),
        w: num(t.w, 100, 10_000, f.w),
        d: num(t.d, 100, 10_000, f.d),
        h: num(t.h, 50, 4000, f.h),
        rot: t.rot === 90 || t.rot === 180 || t.rot === 270 ? t.rot : 0,
        flip: t.flip === true,
        color: typeof t.color === 'string' && COLOR.test(t.color) ? t.color.toLowerCase() : f.color,
        pattern: t.pattern && t.pattern !== 'plain' && DESIGN_PATTERN_KEYS.includes(t.pattern) ? t.pattern : 'plain',
      },
    ];
  });
  return { rooms, openings, items };
}

// ───────────────────────── 가구 놓기

/** 벽 두께 mm (3D 벽은 방 변에서 안쪽으로 이만큼). 가구는 이 안쪽 면에 붙는다 */
export const DESIGN_WALL_T = 80;
/** 옮긴 가구가 벽에 붙는 거리 mm */
export const ITEM_SNAP = 150;

type ItemBox = Pick<DesignItem, 'x' | 'y' | 'w' | 'd' | 'rot'>;
type RoomBox = Pick<DesignRoom, 'pts' | 'x' | 'y' | 'w' | 'd'>;

/** 돌린 뒤 평면에서 차지하는 폭 · 깊이 */
export const itemFoot = (it: Pick<DesignItem, 'w' | 'd' | 'rot'>) => (it.rot === 90 || it.rot === 270 ? { fw: it.d, fd: it.w } : { fw: it.w, fd: it.d });
export const itemCenter = (it: ItemBox): Pt => {
  const { fw, fd } = itemFoot(it);
  return [it.x + fw / 2, it.y + fd / 2];
};

type Side = 'top' | 'bottom' | 'left' | 'right';
/** 방의 가로 · 세로 변. side: 가구에서 본 벽 쪽(top = 평면 위쪽 벽) · at: 벽 안쪽 면 좌표 · lo~hi: 벽 구간 */
function axisWalls(r: Pick<DesignRoom, 'pts'>) {
  const out: { side: Side; at: number; lo: number; hi: number }[] = [];
  const sign = polyArea(r.pts) > 0 ? 1 : -1;
  r.pts.forEach((a, i) => {
    const b = r.pts[(i + 1) % r.pts.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1) return;
    // 안쪽 법선 (넓이 양수 = 화면 시계 방향일 때 (-uy, ux))
    const nx = (sign * -(b[1] - a[1])) / L;
    const ny = (sign * (b[0] - a[0])) / L;
    if (a[1] === b[1]) out.push({ side: ny > 0 ? 'top' : 'bottom', at: a[1] + (ny > 0 ? DESIGN_WALL_T : -DESIGN_WALL_T), lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]) });
    else if (a[0] === b[0]) out.push({ side: nx > 0 ? 'left' : 'right', at: a[0] + (nx > 0 ? DESIGN_WALL_T : -DESIGN_WALL_T), lo: Math.min(a[1], b[1]), hi: Math.max(a[1], b[1]) });
  });
  return out;
}
/** 벽 쪽 → 등을 그 벽에 대는 rot (rot 0 의 앞면이 아래(+y)라 위 벽이 0) */
const SIDE_ROT: Record<Side, number> = { top: 0, right: 90, bottom: 180, left: 270 };

/** 점이 든 방 (없으면 가운데가 가장 가까운 방) */
function roomAt(p: Pt, rooms: RoomBox[]) {
  const inside = rooms.find((r) => inPoly(p, r.pts));
  if (inside) return inside;
  const dist = (r: RoomBox) => Math.hypot(p[0] - (r.x + r.w / 2), p[1] - (r.y + r.d / 2));
  return rooms.reduce<RoomBox | undefined>((best, r) => (!best || dist(r) < dist(best) ? r : best), undefined);
}

/** 옮긴 가구: 벽 안쪽 면에서 ITEM_SNAP 안이면 그 벽에 딱 붙인다 (방향은 그대로) */
export function snapItem<T extends ItemBox>(it: T, rooms: RoomBox[]): T {
  const r = roomAt(itemCenter(it), rooms);
  if (!r) return it;
  const { fw, fd } = itemFoot(it);
  let { x, y } = it;
  let bx = ITEM_SNAP;
  let by = ITEM_SNAP;
  for (const w of axisWalls(r)) {
    const horiz = w.side === 'top' || w.side === 'bottom';
    const [s0, s1] = horiz ? [it.x, it.x + fw] : [it.y, it.y + fd];
    if (s1 <= w.lo || s0 >= w.hi) continue;
    const gap = w.side === 'top' ? it.y - w.at : w.side === 'bottom' ? w.at - (it.y + fd) : w.side === 'left' ? it.x - w.at : w.at - (it.x + fw);
    // 벽 너머로 넘어간 것(gap 음수)도 조금이면 안으로
    if (Math.abs(gap) >= (horiz ? by : bx)) continue;
    if (horiz) (by = Math.abs(gap)), (y = w.side === 'top' ? w.at : w.at - fd);
    else (bx = Math.abs(gap)), (x = w.side === 'left' ? w.at : w.at - fw);
  }
  return { ...it, x, y };
}

/** 가장 가까운 벽에 등을 대고 붙인다 (방향도 돌린다). 벽 구간 밖으로 나가지 않게 민다 */
export function fitToWall<T extends ItemBox>(it: T, rooms: RoomBox[]): T {
  const c = itemCenter(it);
  const r = roomAt(c, rooms);
  if (!r) return it;
  let best: { w: ReturnType<typeof axisWalls>[number]; dist: number } | null = null;
  for (const w of axisWalls(r)) {
    const horiz = w.side === 'top' || w.side === 'bottom';
    const along = horiz ? c[0] : c[1];
    const off = along < w.lo ? w.lo - along : along > w.hi ? along - w.hi : 0;
    const dist = Math.abs((horiz ? c[1] : c[0]) - w.at) + off * 2;
    if (!best || dist < best.dist) best = { w, dist };
  }
  if (!best) return it;
  const { w } = best;
  const rot = SIDE_ROT[w.side];
  const { fw, fd } = itemFoot({ ...it, rot });
  const slide = (v: number, size: number) => (w.hi - w.lo - 2 * DESIGN_WALL_T <= size ? w.lo + DESIGN_WALL_T : Math.min(Math.max(v, w.lo + DESIGN_WALL_T), w.hi - DESIGN_WALL_T - size));
  if (w.side === 'top' || w.side === 'bottom') return { ...it, rot, x: slide(Math.round((c[0] - fw / 2) / 10) * 10, fw), y: w.side === 'top' ? w.at : w.at - fd };
  return { ...it, rot, y: slide(Math.round((c[1] - fd / 2) / 10) * 10, fd), x: w.side === 'left' ? w.at : w.at - fw };
}

/** 가구 크기 범위 mm (cleanDesign 과 같게) */
export const ITEM_MIN = 100;
export const ITEM_MAX = 10_000;
export const ITEM_H_MIN = 50;
export const ITEM_H_MAX = 4000;
export type ItemEdge = 'l' | 'r' | 't' | 'b';
/**
 * 평면에서 본 한쪽 변(l 왼 · r 오른 · t 위 · b 아래)을 size 로 늘리거나 줄인다. 반대쪽 변은 그대로.
 * 돌린 가구(90 · 270)는 평면 가로가 깊이(d)라서 w · d 를 알맞게 바꾼다. 10mm 단위.
 */
export function resizeItem<T extends ItemBox>(it: T, edge: ItemEdge, size: number): T {
  const s = Math.min(ITEM_MAX, Math.max(ITEM_MIN, Math.round(size / 10) * 10));
  const { fw, fd } = itemFoot(it);
  const side = it.rot === 90 || it.rot === 270;
  if (edge === 'l' || edge === 'r') return { ...it, x: edge === 'l' ? it.x + fw - s : it.x, ...(side ? { d: s } : { w: s }) };
  return { ...it, y: edge === 't' ? it.y + fd - s : it.y, ...(side ? { w: s } : { d: s }) };
}
/** 앞면 쪽 변 (rot 0 = 아래 b, 90 = 왼쪽 l, 180 = 위 t, 270 = 오른쪽 r) */
export const frontEdge = (rot: number): ItemEdge => (rot === 90 ? 'l' : rot === 180 ? 't' : rot === 270 ? 'r' : 'b');
/**
 * 입력 칸 · 버튼으로 폭 · 깊이 바꾸기: 폭은 가운데 기준으로 양옆, 깊이는 등(벽 쪽)을 그대로 두고 앞으로.
 * 벽에 붙인 장 · 침대가 벽에서 떨어지지 않는다.
 */
export function setItemSize<T extends ItemBox>(it: T, key: 'w' | 'd', size: number): T {
  const s = Math.min(ITEM_MAX, Math.max(ITEM_MIN, Math.round(size / 10) * 10));
  if (key === 'd') return resizeItem(it, frontEdge(it.rot), s);
  const [cx, cy] = itemCenter(it);
  const next = { ...it, w: s };
  const { fw, fd } = itemFoot(next);
  return { ...next, x: Math.round(cx - fw / 2), y: Math.round(cy - fd / 2) };
}

/** 가운데를 그대로 두고 시계 방향으로 90° */
export function rotateItem<T extends ItemBox>(it: T): T {
  const [cx, cy] = itemCenter(it);
  const rot = (it.rot + 90) % 360;
  const { fw, fd } = itemFoot({ ...it, rot });
  return { ...it, rot, x: Math.round(cx - fw / 2), y: Math.round(cy - fd / 2) };
}

// ───────────────────────── 물량

/** 이 방 벽에 붙은 문 · 창 */
export function roomOpenings(r: Pick<DesignRoom, 'pts'>, openings: DesignOpening[]) {
  return openings.flatMap((o) => {
    const at = openingOnRoom(o, r);
    return at ? [{ o, ...at }] : [];
  });
}

/** 방 하나의 물량 (㎡ · m, 소수 둘째 자리). 벽 면적은 둘레 × 높이에서 붙은 문 · 창을 뺀 값 */
export function roomQty(r: Pick<DesignRoom, 'pts' | 'h'>, openings: DesignOpening[] = []) {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const floor = Math.abs(polyArea(r.pts)) / 1e6;
  const perimeter = polyPerimeter(r.pts) / 1000;
  const ops = roomOpenings(r, openings);
  const cut = ops.reduce((s, { o }) => s + (o.w * Math.max(0, Math.min(o.h, r.h - o.sill))) / 1e6, 0);
  return {
    floorM2: r2(floor),
    ceilingM2: r2(floor),
    wallM2: r2(Math.max(0, (perimeter * r.h) / 1000 - cut)),
    perimeterM: r2(perimeter),
    pyeong: r2(floor / 3.3058),
    doors: ops.filter((x) => isDoorKind(x.o.kind)).length,
    windows: ops.filter((x) => x.o.kind === 'window' || x.o.kind === 'slide').length,
  };
}

export function designQty(d: DesignData) {
  const rooms = d.rooms.map((r) => ({ id: r.id, name: r.name, kind: r.kind, ...roomQty(r, d.openings) }));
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
    doors: d.openings.filter((o) => isDoorKind(o.kind)).length,
    windows: d.openings.filter((o) => o.kind === 'window' || o.kind === 'slide').length,
  };
}

/**
 * 마감재 단위로 수량 잡기. 면적 단위(㎡ · 평)는 그 면 면적(벽은 문 · 창을 뺀 값), m 는 둘레, 롤은 벽지 한 롤 16.5㎡ 로 올림.
 * 그 밖의 단위(개 · 박스 · 식 …)는 1 로 두고 guess 로 표시한다(견적에서 직접 고친다).
 */
export function qtyFor(unit: string, surface: DesignSurface, r: Pick<DesignRoom, 'pts' | 'h'>, openings: DesignOpening[] = []): { qty: number; guess: boolean } {
  const q = roomQty(r, openings);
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
  surface: DesignSurface | 'opening';
  guess: boolean;
}

const COUNT_UNITS = ['개', 'ea', '세트', '짝', '틀', '조'];

/** 방마다 마감재를 고른 면 + 제품을 고른 문 · 창을 견적 줄로. 공종은 마감재 분류에서(trade), 공간은 방 이름 */
export function designLines(d: DesignData, mats: DesignMaterial[], trade: (category: string) => string): DesignLine[] {
  const byId = new Map(mats.map((m) => [m.id, m]));
  const name = (m: DesignMaterial) => [m.brand, m.name].filter(Boolean).join(' ').slice(0, 100);
  const surf = d.rooms.flatMap((r) =>
    DESIGN_SURFACE_KEYS.flatMap((s): DesignLine[] => {
      const m = r[s].materialId ? byId.get(r[s].materialId!) : undefined;
      if (!m) return [];
      const q = qtyFor(m.unit, s, r, d.openings);
      return [{ space: r.name.slice(0, 30), trade: trade(m.category), name: name(m), spec: [DESIGN_SURFACES[s], m.spec].filter(Boolean).join(' · ').slice(0, 100), unit: m.unit.slice(0, 10), qty: q.qty, price: m.price, materialId: m.id, surface: s, guess: q.guess }];
    }),
  );
  // 문 · 창: 붙은 첫 방(없으면 '공통')에 같은 제품끼리 개수로 묶는다
  const ops = new Map<string, DesignLine>();
  for (const o of d.openings) {
    const m = o.materialId ? byId.get(o.materialId) : undefined;
    if (!m) continue;
    const room = d.rooms.find((r) => openingOnRoom(o, r));
    const space = (room?.name ?? '공통').slice(0, 30);
    const key = `${space}|${m.id}`;
    const count = COUNT_UNITS.includes(m.unit.trim().toLowerCase());
    const cur = ops.get(key);
    if (cur) cur.qty += 1;
    else ops.set(key, { space, trade: trade(m.category), name: name(m), spec: [DESIGN_OPENINGS[o.kind].label, m.spec].filter(Boolean).join(' · ').slice(0, 100), unit: m.unit.slice(0, 10), qty: 1, price: m.price, materialId: m.id, surface: 'opening', guess: !count });
  }
  return [...surf, ...ops.values()];
}

// ───────────────────────── 문 · 창 자동 배치

/** 두 방이 맞닿은 구간 (축에 나란한 변끼리) */
function sharedSegments(a: DesignRoom, b: DesignRoom) {
  const out: { x1: number; y1: number; x2: number; y2: number; len: number }[] = [];
  const eps = 30;
  a.pts.forEach((p, i) => {
    const q = a.pts[(i + 1) % a.pts.length];
    b.pts.forEach((s, j) => {
      const t = b.pts[(j + 1) % b.pts.length];
      if (Math.abs(p[1] - q[1]) < eps && Math.abs(s[1] - t[1]) < eps && Math.abs(p[1] - s[1]) < eps) {
        const lo = Math.max(Math.min(p[0], q[0]), Math.min(s[0], t[0]));
        const hi = Math.min(Math.max(p[0], q[0]), Math.max(s[0], t[0]));
        if (hi - lo > 600) out.push({ x1: lo, y1: p[1], x2: hi, y2: p[1], len: hi - lo });
      } else if (Math.abs(p[0] - q[0]) < eps && Math.abs(s[0] - t[0]) < eps && Math.abs(p[0] - s[0]) < eps) {
        const lo = Math.max(Math.min(p[1], q[1]), Math.min(s[1], t[1]));
        const hi = Math.min(Math.max(p[1], q[1]), Math.max(s[1], t[1]));
        if (hi - lo > 600) out.push({ x1: p[0], y1: lo, x2: p[0], y2: hi, len: hi - lo });
      }
    });
  });
  return out;
}

const PUBLIC: DesignRoomKind[] = ['living', 'kitchen', 'entry', 'etc'];

/**
 * 평면에 문 · 창을 그럴듯하게 놓는다 (기본 배치 · 평면도 읽기 뒤).
 * 방(침실 · 욕실 · 드레스룸)마다 거실 · 주방 · 현관 쪽 맞닿은 벽에 문 하나, 발코니와 맞닿은 벽엔 큰 창,
 * 바깥 벽(다른 방과 안 닿은 변)엔 거실 · 침실 · 주방 창, 현관 바깥 벽엔 현관문.
 */
export function autoOpenings(rooms: DesignRoom[]): DesignOpening[] {
  const out: DesignOpening[] = [];
  let n = 0;
  const add = (kind: DesignOpeningKind, x: number, y: number, w?: number) => {
    const k = DESIGN_OPENINGS[kind];
    out.push({ id: `o${++n}`, kind, x: Math.round(x), y: Math.round(y), w: w ?? k.w, h: k.h, sill: k.sill, materialId: null });
  };
  const doorAt = (s: { x1: number; y1: number; x2: number; y2: number; len: number }) => {
    // 모서리에서 조금 떨어진 곳(문틀 + 반 폭)
    const off = Math.min(s.len / 2, 650);
    if (s.y1 === s.y2) add('door', s.x1 + off, s.y1);
    else add('door', s.x1, s.y1 + off);
  };
  const done = new Set<string>();
  for (const r of rooms) {
    if (r.kind === 'balcony' || PUBLIC.includes(r.kind)) continue;
    const cands = rooms
      .filter((o) => o.id !== r.id && o.kind !== 'balcony')
      .flatMap((o) => sharedSegments(r, o).map((s) => ({ o, s, pub: PUBLIC.includes(o.kind) })))
      .sort((a, b) => Number(b.pub) - Number(a.pub) || b.s.len - a.s.len);
    if (cands[0]) {
      doorAt(cands[0].s);
      done.add([r.id, cands[0].o.id].sort().join('|'));
    }
  }
  // 발코니 쪽: 거실 · 침실 · 주방과 맞닿은 곳에 큰 창
  for (const b of rooms.filter((r) => r.kind === 'balcony'))
    for (const r of rooms.filter((x) => x.kind !== 'balcony'))
      for (const s of sharedSegments(r, b)) {
        const w = Math.min(s.len - 400, 2400);
        if (w >= 900) add('slide', (s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2, Math.round(w / 100) * 100);
      }
  // 바깥 벽: 어느 방과도 안 닿는 변
  for (const r of rooms) {
    r.pts.forEach((p, i) => {
      const q = r.pts[(i + 1) % r.pts.length];
      const mid: Pt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const touch = rooms.some((o) => o.id !== r.id && o.pts.some((a, j) => projectOnSeg(mid, a, o.pts[(j + 1) % o.pts.length]).dist < 60));
      if (touch || len < 1200) return;
      if (r.kind === 'entry') add('entry', mid[0], mid[1]);
      else if (r.kind === 'balcony') add('window', mid[0], mid[1], Math.min(Math.round((len - 600) / 100) * 100, 6000));
      else if (r.kind !== 'bath' && r.kind !== 'dress') add('window', mid[0], mid[1], Math.min(1500, Math.round((len - 600) / 100) * 100));
    });
  }
  return out.filter((o) => o.w >= 300);
}

// ───────────────────────── 기본 배치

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
  const d = cleanDesign({
    rooms: DESIGN_PRESETS[key].rooms.map(([name, kind, x, y, w, d], i) => ({ id: `r${i + 1}`, name, kind, pts: rectPts(x, y, w, d), h: DESIGN_DEFAULT_H })),
  });
  return { ...d, openings: autoOpenings(d.rooms) };
}

/** 사각형 방을 ㄱ자로: 고른 모서리를 가로 · 세로 반씩 잘라낸다 */
export function lShape(r: Pick<DesignRoom, 'x' | 'y' | 'w' | 'd'>, corner: 'tl' | 'tr' | 'br' | 'bl'): Pt[] {
  const { x, y, w, d } = r;
  const cw = Math.round(w / 2 / 50) * 50;
  const cd = Math.round(d / 2 / 50) * 50;
  const X = x + w;
  const Y = y + d;
  if (corner === 'tr') return [[x, y], [X - cw, y], [X - cw, y + cd], [X, y + cd], [X, Y], [x, Y]];
  if (corner === 'tl') return [[x + cw, y], [X, y], [X, Y], [x, Y], [x, y + cd], [x + cw, y + cd]];
  if (corner === 'br') return [[x, y], [X, y], [X, Y - cd], [X - cw, Y - cd], [X - cw, Y], [x, Y]];
  return [[x, y], [X, y], [X, Y], [x + cw, Y], [x + cw, Y - cd], [x, Y - cd]];
}

// ───────────────────────── AI 렌더링

/** AI 렌더링 분위기 (그림 모델에 넘기는 영어 설명) */
export const DESIGN_RENDER_STYLES = {
  natural: { label: '내추럴 우드', prompt: 'warm natural style, light oak wood, linen fabrics, soft beige tones, plants, warm daylight' },
  modern: { label: '모던 화이트', prompt: 'clean modern style, white and light grey surfaces, matte finishes, slim black accents, bright daylight' },
  hotel: { label: '호텔식', prompt: 'luxury hotel style, warm indirect cove lighting, dark wood and marble accents, layered lighting, evening mood' },
  minimal: { label: '미니멀 그레이', prompt: 'minimalist style, concrete-grey and greige palette, hidden storage, very few objects, soft diffused light' },
  classic: { label: '클래식', prompt: 'modern classic style, wall moldings, brass details, cream tones, elegant pendant lights' },
} as const;
export type DesignRenderStyle = keyof typeof DESIGN_RENDER_STYLES;
export const DESIGN_RENDER_STYLE_KEYS = Object.keys(DESIGN_RENDER_STYLES) as DesignRenderStyle[];
