import { cleanDesign, inPoly, itemFoot, labelPoint, type DesignData, type DesignRoom } from './design';

/**
 * 방마다 미리 굽는 360° 실사(로드뷰 한 지점)의 자리와 지문. 화면(admin) · 서버 · 맥미니 굽기 페이지가 같은 계산을 쓴다.
 * 지문이 지금 시안과 같은 그림만 쓰고, 다르면 그 방만 다시 굽는다.
 */

/** 이 자리에 설 수 있나: 방 안, 벽에서 40cm, 가구(둘레 40cm)에 안 걸림 */
function clearAt(data: DesignData, r: DesignRoom, x: number, y: number, wall = 400) {
  return (
    inPoly([x, y], r.pts) &&
    [
      [wall, 0],
      [-wall, 0],
      [0, wall],
      [0, -wall],
    ].every(([dx, dy]) => inPoly([x + dx, y + dy], r.pts)) &&
    !data.items.some((it) => {
      const { fw, fd } = itemFoot(it);
      return x > it.x - 400 && x < it.x + fw + 400 && y > it.y - 400 && y < it.y + fd + 400;
    })
  );
}
/** (cx, cy) 에서 가까운 설 수 있는 곳 (방 꼭짓점 쪽으로 조금씩 옮겨 가며). 없으면 (cx, cy) 그대로 */
function nearClear(data: DesignData, r: DesignRoom, cx: number, cy: number): { x: number; y: number } {
  const cands: [number, number][] = [[cx, cy]];
  for (const k of [0.2, 0.35, 0.5, 0.65]) for (const p of r.pts) cands.push([cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]);
  const hit = cands.find(([x, y]) => clearAt(data, r, x, y));
  const [x, y] = hit ?? [cx, cy];
  return { x: Math.round(x), y: Math.round(y) };
}

/** 방 하나의 360° 자리 (mm): 방 가운데에서 가까운 곳 중 가구(둘레 40cm)에 안 걸리는 곳 */
export function panoSpot(data0: DesignData, r0: DesignRoom): { x: number; y: number } {
  // 저장 전후(소수점 반올림)로 자리가 달라지지 않게 서버 모양으로
  const data = canon(data0);
  const r = data.rooms.find((x) => x.id === r0.id) ?? r0;
  const [cx, cy] = labelPoint(r.pts);
  return nearClear(data, r, cx, cy);
}

/** 로드뷰 자리 간격 (mm): 사람이 한두 걸음 걷는 만큼 */
export const PANO_STEP = 700;
/** 방 하나에 자리 최대 개수 (아주 큰 방에서 굽는 시간이 끝없이 늘지 않게) */
const ROOM_MAX = 60;

/**
 * 방 하나의 360° 자리들 (로드뷰식: 화살표로 자리에서 자리로 걷는다). 첫 자리는 panoSpot.
 * 그다음은 방 안을 70cm 간격 바둑판으로 찍어 설 수 있는 곳만 (첫 자리 가까운 순서, 서로 42cm 안쪽이면 하나로)
 */
export function panoSpots(data0: DesignData, r0: DesignRoom): { x: number; y: number }[] {
  const data = canon(data0);
  const r = data.rooms.find((x) => x.id === r0.id) ?? r0;
  const first = panoSpot(data, r);
  const xs = r.pts.map((p) => p[0]);
  const ys = r.pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  // 바둑판은 방 한가운데에 맞춘다 (벽 쪽 남는 폭이 양쪽 같게)
  const nx = Math.floor((x1 - x0) / PANO_STEP);
  const ny = Math.floor((y1 - y0) / PANO_STEP);
  const sx = (x0 + x1) / 2 - (nx / 2) * PANO_STEP;
  const sy = (y0 + y1) / 2 - (ny / 2) * PANO_STEP;
  const cands: { x: number; y: number }[] = [];
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= ny; j++) {
      const x = Math.round(sx + i * PANO_STEP);
      const y = Math.round(sy + j * PANO_STEP);
      if (clearAt(data, r, x, y)) cands.push({ x, y });
    }
  // 첫 자리에서 가까운 순서 (같은 거리면 좌표 순서라 늘 같은 순서 · 같은 저장 이름)
  cands.sort((a, b) => Math.hypot(a.x - first.x, a.y - first.y) - Math.hypot(b.x - first.x, b.y - first.y) || a.x - b.x || a.y - b.y);
  const out = [first];
  for (const p of cands) {
    if (out.length >= ROOM_MAX) break;
    if (out.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < PANO_STEP * 0.6)) continue;
    out.push(p);
  }
  // 복도처럼 좁은 곳은 바둑판 줄이 벽에 붙어 다 빠진다: 10cm 촘촘히 훑어 남은 빈 곳(가까운 자리에서 간격의 0.9배(63cm) 넘게 떨어진 곳)을 채운다.
  // 벽에서 넉넉한(55cm) 곳 → 40cm 곳 순서로 골라 좁은 길 한가운데에 서게. 앞 자리들 뒤에 붙으니 이미 구운 자리 이름은 그대로
  const FINE = 100;
  for (const wall of [550, 400]) {
    const fill: { x: number; y: number }[] = [];
    for (let x = Math.ceil(x0 / FINE) * FINE; x <= x1; x += FINE)
      for (let y = Math.ceil(y0 / FINE) * FINE; y <= y1; y += FINE) if (clearAt(data, r, x, y, wall)) fill.push({ x, y });
    fill.sort((a, b) => Math.hypot(a.x - first.x, a.y - first.y) - Math.hypot(b.x - first.x, b.y - first.y) || a.x - b.x || a.y - b.y);
    for (const p of fill) {
      if (out.length >= ROOM_MAX) break;
      if (out.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < PANO_STEP * 0.9)) continue;
      out.push(p);
    }
  }
  return out;
}

/** 집 전체 360° 자리 목록. key 는 저장 이름(첫 자리는 방 id, 그다음은 방id#1 · #2) */
export function panoSpotList(data: DesignData): { key: string; roomId: string; x: number; y: number }[] {
  return data.rooms.flatMap((r) => panoSpots(data, r).map((p, i) => ({ key: i ? `${r.id}#${i}` : r.id, roomId: r.id, ...p })));
}

/** 문자열 지문 (FNV-1a 32비트 둘) */
function fnv(s: string) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/**
 * 방 하나의 지문: 모든 방 모양(벽은 옆 방에도 보인다) · 문창 · 이 방 마감 · 이 방 안(가운데 기준) 가구.
 * 다른 방 가구를 옮겨도 이 방 그림은 그대로 쓴다.
 */
export function panoHash(data: DesignData, r: DesignRoom) {
  // 서버에 저장하면 돌아오는 모양(cleanDesign)으로 맞춰서 지문을 낸다: 저장 전후로 칸 순서 · 빠진 기본값만 다른데 다시 굽지 않게
  const c = canon(data);
  const room = c.rooms.find((x) => x.id === r.id) ?? cleanDesign({ rooms: [r] }).rooms[0]!;
  const inRoom = c.items.filter((it) => {
    const { fw, fd } = itemFoot(it);
    return inPoly([it.x + fw / 2, it.y + fd / 2], room.pts);
  });
  // v7: 마루 · 헤링본 · 콘크리트 · 벽지 · 천 · 원목 가구가 실제 재질 사진으로, 식탁 · TV장이 실제 모델로 바뀌어 다시 굽는다
  return 'v7' + fnv(JSON.stringify([c.rooms.map((x) => [x.pts, x.h]), c.openings, room, inRoom]));
}
/** 같은 시안이면 한 번만 정리 (방마다 부르니까) */
const canonCache = new WeakMap<DesignData, DesignData>();
function canon(d: DesignData) {
  let c = canonCache.get(d);
  if (!c) canonCache.set(d, (c = cleanDesign(d)));
  return c;
}

/** 시안에서 다시 구워야 할 방 (저장된 360° 의 방 · 자리 · 지문이 지금 시안과 다른 방) */
export function staleRooms(data: DesignData, panos: { roomId: string; x: number; y: number; hash: string }[]) {
  return data.rooms.filter((r) => {
    const sp = panoSpot(data, r);
    const h = panoHash(data, r);
    return !panos.some((p) => p.roomId === r.id && p.hash === h && p.x === sp.x && p.y === sp.y);
  });
}
