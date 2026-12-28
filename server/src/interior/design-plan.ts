import {
  DESIGN_OPENINGS,
  DESIGN_OPENING_KEYS,
  DESIGN_ROOM_KINDS,
  DESIGN_ROOM_KIND_KEYS,
  autoOpenings,
  cleanDesign,
  openingOnRoom,
  polyArea,
  snapToWall,
  type DesignData,
  type DesignOpening,
  type DesignOpeningKind,
  type DesignRoom,
  type Pt,
} from '@the-besir/shared';

/** Claude 가 평면도 그림을 읽고 돌려줄 JSON 모양 (구조화 출력) */
export const PLAN_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    rooms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          kind: { type: 'string', enum: DESIGN_ROOM_KIND_KEYS },
          pts: {
            type: 'array',
            items: { type: 'array', items: { type: 'number' } },
          },
        },
        required: ['name', 'kind', 'pts'],
        additionalProperties: false,
      },
    },
    openings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: DESIGN_OPENING_KEYS },
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number' },
          // 여닫이 문 기호: 경첩(호의 중심) · 열린 문짝 끝. 창 · 미닫이 · 뚫린 곳은 null
          hinge: { type: ['array', 'null'], items: { type: 'number' } },
          leaf: { type: ['array', 'null'], items: { type: 'number' } },
        },
        required: ['kind', 'x', 'y', 'w', 'hinge', 'leaf'],
        additionalProperties: false,
      },
    },
    note: { type: 'string' },
  },
  required: ['rooms', 'openings', 'note'],
  additionalProperties: false,
};

const KINDS = DESIGN_ROOM_KIND_KEYS.map(
  (k) => `${k}=${DESIGN_ROOM_KINDS[k].label}`,
).join(', ');
const OPEN = DESIGN_OPENING_KEYS.map(
  (k) => `${k}=${DESIGN_OPENINGS[k].label}`,
).join(', ');

export const PLAN_INSTRUCTIONS = `너는 한국 아파트 평면도 그림을 읽어 인테리어 3D 편집기의 방 배치 JSON 으로 옮긴다.
규칙:
- 좌표 단위는 mm. 원점은 평면도의 왼쪽 위, x 는 오른쪽, y 는 아래쪽으로 커진다.
- 방마다 바닥 모양을 꼭짓점 목록(pts: [[x,y], ...])으로. 벽 두께 가운데 선을 따른다. 대부분 직각이니 변은 가로 · 세로로만 긋고, ㄱ자 방은 꼭짓점 6개로.
- 맞닿은 방은 같은 벽선을 같이 쓴다(틈 · 겹침 없이). 거실과 주방이 트여 있으면 그림의 구분대로 둘로 나누거나, 구분이 없으면 '거실 · 주방' 하나로.
- 발코니 · 다용도실 · 실외기실도 넣는다(발코니는 kind=balcony). 현관은 entry, 드레스룸 · 붙박이 수납실은 dress, 화장실은 bath.
- kind: ${KINDS}
- 이름은 그림에 적힌 대로(침실1, 안방, 거실 등). 없으면 종류 이름.
- 크기: 치수가 적혀 있으면 그 숫자를 쓰고, 없으면 전용면적(발코니 뺀 방 넓이 합)에 맞게 비율로 정한다.
- 문 · 창(openings): 그 벽선 위의 가운데 점(x, y)과 폭(w, mm). kind: ${OPEN}. 발코니로 나가는 큰 창 · 문은 slide, 문틀 없이 뚫린 곳은 opening.
- 여닫이 문(door · entry · double)은 평면도의 문 기호를 그대로 옮긴다. 문 기호는 벽에서 직각으로 선 곧은 선(열린 문짝)과 그 끝에서 벽으로 이어지는 1/4 원호다.
  - hinge: 곧은 문짝 선이 벽과 만나는 점 = 원호의 중심 [x, y]. 문 폭의 한쪽 끝에 있다.
  - leaf: 곧은 문짝 선의 벽 반대쪽 끝 [x, y]. 문이 열리는 방 쪽에 있다(원호가 그려진 쪽).
  - 문마다 원호가 어느 방 쪽에 그려졌는지, 경첩이 문 폭의 어느 끝인지 그림을 확대해 보고 정한다. 짐작하지 말고 그림대로.
  - 양쪽 여닫이(double)는 hinge 를 한쪽 끝, leaf 를 그 문짝 끝으로. 창 · 미닫이 · 폴딩 · 큰 창 · 뚫린 곳은 hinge · leaf 를 null.
- note 에는 읽기 어려웠던 곳이나 짐작한 부분을 한두 문장으로.`;

const GRID = 50;
/** 경첩 · 문짝 끝으로 방향을 정하는 문 (미닫이 · 폴딩은 기본값) */
const SWING_KINDS: DesignOpeningKind[] = ['door', 'entry', 'double'];

const pt = (v: unknown): Pt | null =>
  Array.isArray(v) &&
  typeof v[0] === 'number' &&
  typeof v[1] === 'number' &&
  Number.isFinite(v[0]) &&
  Number.isFinite(v[1])
    ? [v[0], v[1]]
    : null;

/** 편집기(design-plan.tsx openingDir)와 같게: 문이 놓인 첫 방의 변 방향 */
export function openingDir(
  o: Pick<DesignOpening, 'x' | 'y' | 'w'>,
  rooms: Pick<DesignRoom, 'pts'>[],
): Pt {
  for (const r of rooms) {
    const at = openingOnRoom(o, r);
    if (at) {
      const a = r.pts[at.edge];
      const b = r.pts[(at.edge + 1) % r.pts.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    }
  }
  return [1, 0];
}

/**
 * 경첩 · 문짝 끝 → 편집기의 hinge · swing.
 * 편집기는 문 폭 양 끝 a = 가운데 - u·w/2, b = 가운데 + u·w/2 에서 경첩을 a 에 두고(hinge 면 b),
 * 문짝을 벽의 n = (-uy, ux) 쪽으로 연다(swing 이면 반대쪽)
 */
export function doorFlags(
  o: Pick<DesignOpening, 'x' | 'y' | 'w'>,
  u: Pt,
  hinge: Pt,
  leaf: Pt,
): { hinge: boolean; swing: boolean } | null {
  const [ux, uy] = u;
  const a: Pt = [o.x - (ux * o.w) / 2, o.y - (uy * o.w) / 2];
  const b: Pt = [o.x + (ux * o.w) / 2, o.y + (uy * o.w) / 2];
  // 문에서 너무 먼 점은 믿지 않는다
  if (Math.hypot(hinge[0] - o.x, hinge[1] - o.y) > o.w * 1.5) return null;
  const da = Math.hypot(hinge[0] - a[0], hinge[1] - a[1]);
  const db = Math.hypot(hinge[0] - b[0], hinge[1] - b[1]);
  const side = (leaf[0] - hinge[0]) * -uy + (leaf[1] - hinge[1]) * ux;
  // 문짝 끝이 벽선 위에 있으면(방향을 알 수 없음) 여는 쪽은 기본값
  const swing = Math.abs(side) < o.w * 0.15 ? null : side < 0;
  return { hinge: db < da, swing: swing ?? false };
}
const snap = (v: number) => Math.round(v / GRID) * GRID;

interface RawPlan {
  rooms?: { name?: unknown; kind?: unknown; pts?: unknown }[];
  openings?: {
    kind?: unknown;
    x?: unknown;
    y?: unknown;
    w?: unknown;
    hinge?: unknown;
    leaf?: unknown;
  }[];
  note?: unknown;
}

/**
 * Claude 가 읽은 평면도 → 편집기 시안.
 * - 전용면적을 알면 발코니 뺀 방 넓이 합이 맞게 크기를 맞춘다(0.5 ~ 2배 안에서만)
 * - 5cm 격자에 맞추고 왼쪽 위를 (0,0) 으로
 * - 문 · 창은 가까운 벽에 붙이고, 하나도 못 쓰면 자동 배치
 */
export function planToDesign(
  raw: unknown,
  exclusiveM2?: number | null,
): { data: DesignData; note: string; scaled: number } {
  const j = (raw ?? {}) as RawPlan;
  const rooms0 = (Array.isArray(j.rooms) ? j.rooms : []).flatMap((r) => {
    const pts = (Array.isArray(r.pts) ? r.pts : []).flatMap((p) =>
      Array.isArray(p) &&
      typeof p[0] === 'number' &&
      typeof p[1] === 'number' &&
      Number.isFinite(p[0]) &&
      Number.isFinite(p[1])
        ? [[p[0], p[1]] as Pt]
        : [],
    );
    return pts.length >= 3
      ? [{ name: r.name, kind: r.kind, pts }]
      : ([] as { name: unknown; kind: unknown; pts: Pt[] }[]);
  });
  if (!rooms0.length) throw new Error('평면도에서 방을 찾지 못했어요.');
  const inner = rooms0
    .filter((r) => r.kind !== 'balcony')
    .reduce((s, r) => s + Math.abs(polyArea(r.pts)), 0);
  let f = 1;
  if (exclusiveM2 && inner > 0) {
    const want = Math.sqrt((exclusiveM2 * 1e6) / inner);
    if (want > 0.5 && want < 2 && Math.abs(want - 1) > 0.03) f = want;
  }
  const x0 = Math.min(...rooms0.flatMap((r) => r.pts.map((p) => p[0])));
  const y0 = Math.min(...rooms0.flatMap((r) => r.pts.map((p) => p[1])));
  const tf = ([x, y]: Pt): Pt => [snap((x - x0) * f), snap((y - y0) * f)];
  const rooms = rooms0.map((r, i) => ({
    id: `r${i + 1}`,
    name: r.name,
    kind: r.kind,
    pts: r.pts.map(tf),
  }));
  // 한 번 다듬어(방향 · 중복 꼭짓점 정리) 벽 붙이기에 쓴다
  const base = cleanDesign({ rooms, openings: [], items: [] });
  /** 격자에 맞추지 않은 좌표 변환 (경첩 · 문짝 끝 판단용) */
  const tfRaw = ([x, y]: Pt): Pt => [(x - x0) * f, (y - y0) * f];
  const marks = new Map<string, { hinge: Pt; leaf: Pt }>();
  const openings = (Array.isArray(j.openings) ? j.openings : []).flatMap(
    (o, i) => {
      if (typeof o.x !== 'number' || typeof o.y !== 'number') return [];
      const kind: DesignOpeningKind = DESIGN_OPENING_KEYS.includes(
        o.kind as DesignOpeningKind,
      )
        ? (o.kind as DesignOpeningKind)
        : 'door';
      const at = snapToWall(tf([o.x, o.y]), base.rooms);
      if (!at) return [];
      const k = DESIGN_OPENINGS[kind];
      const w = typeof o.w === 'number' && o.w > 0 ? snap(o.w * f) || k.w : k.w;
      const h = pt(o.hinge);
      const l = pt(o.leaf);
      if (SWING_KINDS.includes(kind) && h && l)
        marks.set(`o${i + 1}`, { hinge: tfRaw(h), leaf: tfRaw(l) });
      return [
        {
          id: `o${i + 1}`,
          kind,
          x: at[0],
          y: at[1],
          w,
          h: k.h,
          sill: k.sill,
          materialId: null,
        },
      ];
    },
  );
  const data = cleanDesign({
    rooms: base.rooms,
    openings: openings.length ? openings : autoOpenings(base.rooms),
    items: [],
  });
  if (!data.openings.length) data.openings = autoOpenings(data.rooms);
  // 문이 열리는 쪽 · 경첩 끝을 평면도 그림대로
  data.openings = data.openings.map((o) => {
    const m = marks.get(o.id);
    if (!m) return o;
    const fl = doorFlags(o, openingDir(o, data.rooms), m.hinge, m.leaf);
    if (!fl) return o;
    const rest = { ...o };
    delete rest.swing;
    delete rest.hinge;
    return {
      ...rest,
      ...(fl.swing ? { swing: true } : {}),
      ...(fl.hinge && o.kind !== 'double' ? { hinge: true } : {}),
    };
  });
  return {
    data,
    note: typeof j.note === 'string' ? j.note.slice(0, 300) : '',
    scaled: Math.round(f * 100) / 100,
  };
}
