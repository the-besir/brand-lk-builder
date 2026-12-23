import {
  DESIGN_OPENINGS,
  DESIGN_OPENING_KEYS,
  DESIGN_ROOM_KINDS,
  DESIGN_ROOM_KIND_KEYS,
  autoOpenings,
  cleanDesign,
  polyArea,
  snapToWall,
  type DesignData,
  type DesignOpeningKind,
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
        },
        required: ['kind', 'x', 'y', 'w'],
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
- note 에는 읽기 어려웠던 곳이나 짐작한 부분을 한두 문장으로.`;

const GRID = 50;
const snap = (v: number) => Math.round(v / GRID) * GRID;

interface RawPlan {
  rooms?: { name?: unknown; kind?: unknown; pts?: unknown }[];
  openings?: { kind?: unknown; x?: unknown; y?: unknown; w?: unknown }[];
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
  return {
    data,
    note: typeof j.note === 'string' ? j.note.slice(0, 300) : '',
    scaled: Math.round(f * 100) / 100,
  };
}
