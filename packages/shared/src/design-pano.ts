import { cleanDesign, inPoly, itemFoot, labelPoint, type DesignData, type DesignRoom } from './design';

/**
 * 방마다 미리 굽는 360° 실사(로드뷰 한 지점)의 자리와 지문. 화면(admin) · 서버 · 맥미니 굽기 페이지가 같은 계산을 쓴다.
 * 지문이 지금 시안과 같은 그림만 쓰고, 다르면 그 방만 다시 굽는다.
 */

/** 방 하나의 360° 자리 (mm): 방 가운데에서 가까운 곳 중 가구(둘레 40cm)에 안 걸리는 곳 */
export function panoSpot(data0: DesignData, r0: DesignRoom): { x: number; y: number } {
  // 저장 전후(소수점 반올림)로 자리가 달라지지 않게 서버 모양으로
  const data = canon(data0);
  const r = data.rooms.find((x) => x.id === r0.id) ?? r0;
  const [cx, cy] = labelPoint(r.pts);
  const clear = (x: number, y: number) =>
    inPoly([x, y], r.pts) &&
    // 벽에서 40cm 는 떨어지게
    [
      [400, 0],
      [-400, 0],
      [0, 400],
      [0, -400],
    ].every(([dx, dy]) => inPoly([x + dx, y + dy], r.pts)) &&
    !data.items.some((it) => {
      const { fw, fd } = itemFoot(it);
      return x > it.x - 400 && x < it.x + fw + 400 && y > it.y - 400 && y < it.y + fd + 400;
    });
  const cands: [number, number][] = [[cx, cy]];
  for (const k of [0.2, 0.35, 0.5, 0.65]) for (const p of r.pts) cands.push([cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]);
  const hit = cands.find(([x, y]) => clear(x, y));
  const [x, y] = hit ?? [cx, cy];
  return { x: Math.round(x), y: Math.round(y) };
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
  // v6: 1인 소파 · 거실 테이블 · 사이드 테이블 · 의자 · 화분이 실제 3D 모델로 바뀌어 다시 굽는다
  return 'v6' + fnv(JSON.stringify([c.rooms.map((x) => [x.pts, x.h]), c.openings, room, inRoom]));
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
