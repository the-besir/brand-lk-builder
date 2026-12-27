import {
  DESIGN_WALL_T,
  autoOpenings,
  fitToWall,
  itemFoot,
  rotateItem,
  snapItem,
  cleanDesign,
  designLines,
  designQty,
  lShape,
  openingOnRoom,
  polyArea,
  presetDesign,
  presetForPyeong,
  qtyFor,
  rectPts,
  roomQty,
  snapToWall,
} from '@the-besir/shared';
import { designTrade } from './design.service';

describe('3D 상담 스튜디오 평면', () => {
  it('cleanDesign: 모르는 칸 · 범위 밖 값 · 겹치는 id 를 다듬고, 예전 사각형은 꼭짓점으로', () => {
    const d = cleanDesign({
      rooms: [
        {
          id: 'a',
          name: '  ',
          kind: 'zzz',
          x: 0,
          y: 0,
          w: 10,
          d: 99999,
          h: 100,
          floor: { color: 'red', materialId: 5, pattern: 'x' },
        },
        {
          id: 'a',
          name: '거실',
          kind: 'living',
          pts: [
            [0, 0],
            [0, 3000],
            [4000, 3000],
            [4000, 0],
            [0, 0],
          ],
          wall: { color: '#ABCDEF', tile: 1 },
        },
        {
          id: 'b',
          pts: [
            [0, 0],
            [10, 0],
            [10, 10],
          ],
        },
      ],
      openings: [{ kind: 'door', x: 2000, y: 0 }, { kind: 'portal' }],
      items: [{ kind: 'sofa', rot: 45 }, { kind: 'rocket' }],
      extra: 1,
    });
    expect(d.rooms[0]).toMatchObject({
      id: 'a',
      name: '기타',
      kind: 'etc',
      x: 0,
      y: 0,
      w: 300,
      d: 30000,
      h: 1800,
    });
    expect(d.rooms[0].pts).toHaveLength(4);
    expect(d.rooms[0].floor).toEqual({
      materialId: null,
      color: '#c8c2b8',
      pattern: 'wood',
      tile: 180,
    });
    expect(d.rooms[1].id).toBe('ax');
    expect(d.rooms[1].pts).toHaveLength(4); // 끝점 중복 제거
    expect(polyArea(d.rooms[1].pts)).toBeGreaterThan(0); // 거꾸로 돈 것을 바로
    expect(d.rooms[1].wall).toMatchObject({
      color: '#abcdef',
      tile: 30,
      pattern: 'paper',
    });
    expect(d.rooms[2].w).toBe(3000); // 너무 작은 다각형은 기본 사각형
    expect(d.openings).toEqual([
      {
        id: 'o1',
        kind: 'door',
        x: 2000,
        y: 0,
        w: 900,
        h: 2100,
        sill: 0,
        materialId: null,
      },
    ]);
    expect(d.items).toHaveLength(1);
    expect(d.items[0]).toMatchObject({ kind: 'sofa', w: 2200, rot: 0 });
    expect(cleanDesign(null)).toEqual({ rooms: [], openings: [], items: [] });
  });

  it('roomQty · qtyFor: 다각형 면적 · 둘레, 벽은 문 · 창을 뺀다, 단위별 수량', () => {
    const r = { pts: rectPts(0, 0, 4000, 5000), h: 2300 };
    expect(roomQty(r)).toMatchObject({
      floorM2: 20,
      ceilingM2: 20,
      wallM2: 41.4,
      perimeterM: 18,
      pyeong: 6.05,
    });
    const ops = cleanDesign({
      openings: [
        { kind: 'door', x: 2000, y: 0 },
        { kind: 'window', x: 4000, y: 2500 },
        { kind: 'door', x: 9000, y: 9000 },
      ],
    }).openings;
    const q = roomQty(r, ops);
    expect(q.wallM2).toBeCloseTo(41.4 - 0.9 * 2.1 - 1.5 * 1.2, 2);
    expect(q.doors).toBe(1);
    expect(q.windows).toBe(1);
    expect(qtyFor('㎡', 'floor', r)).toEqual({ qty: 20, guess: false });
    expect(qtyFor('평', 'floor', r)).toEqual({ qty: 6.1, guess: false });
    expect(qtyFor('m', 'wall', r)).toEqual({ qty: 18, guess: false });
    expect(qtyFor('롤', 'wall', r)).toEqual({ qty: 3, guess: false });
    expect(qtyFor('박스', 'floor', r)).toEqual({ qty: 1, guess: true });
    const L = { pts: lShape({ x: 0, y: 0, w: 4000, d: 4000 }, 'tr'), h: 2300 };
    expect(roomQty(L).floorM2).toBe(12);
    expect(roomQty(L).perimeterM).toBe(16);
  });

  it('문 · 창: 가까운 벽에 붙고, 맞닿은 두 방이 같이 쓴다', () => {
    const a = { pts: rectPts(0, 0, 3000, 3000) };
    const b = { pts: rectPts(3000, 0, 3000, 3000) };
    const o = { x: 3050, y: 1500, w: 900 };
    expect(openingOnRoom(o, a)).toMatchObject({ edge: 1 });
    expect(openingOnRoom(o, b)).toMatchObject({ edge: 3 });
    expect(openingOnRoom({ x: 1500, y: 1500, w: 900 }, a)).toBeNull();
    expect(snapToWall([2800, 1200], [a, b])).toEqual([3000, 1200]);
  });

  it('designLines: 마감재 고른 면 · 문 제품만 공간 · 공종 · 수량으로', () => {
    const d = presetDesign('p24');
    const living = d.rooms.find((r) => r.name === '거실')!;
    living.floor.materialId = 'm1';
    living.wall.materialId = 'm2';
    living.ceiling.materialId = 'gone';
    for (const o of d.openings.filter((x) => x.kind === 'door'))
      o.materialId = 'm3';
    const lines = designLines(
      d,
      [
        {
          id: 'm1',
          category: '바닥',
          brand: 'LX',
          name: '강마루',
          spec: '오크',
          unit: '㎡',
          price: 50000,
        },
        {
          id: 'm2',
          category: '벽 · 도배',
          brand: null,
          name: '실크 벽지',
          spec: null,
          unit: '롤',
          price: 30000,
        },
        {
          id: 'm3',
          category: '도어 · 창호',
          brand: null,
          name: 'ABS 도어',
          spec: null,
          unit: '개',
          price: 250000,
        },
      ],
      designTrade,
    );
    expect(lines[0]).toMatchObject({
      space: '거실',
      trade: '바닥',
      name: 'LX 강마루',
      spec: '바닥 · 오크',
      qty: 15.2,
      price: 50000,
    });
    expect(lines[1]).toMatchObject({
      trade: '도배',
      name: '실크 벽지',
      spec: '벽',
      unit: '롤',
      qty: 2,
    });
    const doors = lines.filter((l) => l.surface === 'opening');
    const doorCount = d.openings.filter((x) => x.kind === 'door').length;
    expect(doors.reduce((s, l) => s + l.qty, 0)).toBe(doorCount);
    expect(doors.every((l) => l.trade === '창호·중문' && !l.guess)).toBe(true);
  });

  it('기본 배치: 평형으로 고르고, 문 · 창이 저절로, 발코니는 집 면적에서 뺀다', () => {
    expect(presetForPyeong(null)).toBe('p32');
    expect(presetForPyeong(24)).toBe('p24');
    expect(presetForPyeong(34)).toBe('p32');
    expect(presetForPyeong(48)).toBe('p45');
    const p32 = presetDesign('p32');
    const q24 = designQty(presetDesign('p24'));
    const q32 = designQty(p32);
    const q45 = designQty(presetDesign('p45'));
    expect(q24.innerM2).toBeLessThan(q32.innerM2);
    expect(q32.innerM2).toBeLessThan(q45.innerM2);
    expect(q32.floorM2 - q32.innerM2).toBeCloseTo(11.3 * 1.5, 1);
    // 침실 · 욕실 · 드레스룸마다 문, 현관문, 발코니 큰 창
    const private_ = p32.rooms.filter((r) =>
      ['bed', 'bath', 'dress'].includes(r.kind),
    );
    for (const r of private_)
      expect(roomQty(r, p32.openings).doors).toBeGreaterThanOrEqual(1);
    expect(
      roomQty(
        p32.rooms.find((r) => r.kind === 'entry')!,
        p32.openings,
      ).doors,
    ).toBeGreaterThanOrEqual(1);
    expect(p32.openings.some((o) => o.kind === 'slide')).toBe(true);
    expect(autoOpenings([])).toEqual([]);
    expect(presetDesign('empty').rooms).toHaveLength(0);
  });

  it('designTrade: 모르는 분류는 기타·관리', () => {
    expect(designTrade('조명')).toBe('조명기구');
    expect(designTrade('없는분류')).toBe('기타·관리');
  });

  it('가구: 벽에 붙이기 · 끌 때 붙기 · 돌리기', () => {
    // 4m × 3m 방, 벽 안쪽 면은 변에서 80mm
    const room = {
      pts: rectPts(0, 0, 4000, 3000),
      x: 0,
      y: 0,
      w: 4000,
      d: 3000,
    };
    const T = DESIGN_WALL_T;
    const base = { x: 3000, y: 1000, w: 1800, d: 600, rot: 0 };
    // 오른쪽 벽이 가장 가깝다 → 등을 오른쪽 벽에 (rot 90, 차지하는 폭 600)
    const a = fitToWall(base, [room]);
    expect(a.rot).toBe(90);
    expect(itemFoot(a)).toEqual({ fw: 600, fd: 1800 });
    expect(a.x + 600).toBe(4000 - T);
    // 위 벽 가까이 끌면 위 벽에 붙고, 멀면 그대로
    expect(snapItem({ ...base, x: 1000, y: T + 120 }, [room]).y).toBe(T);
    expect(snapItem({ ...base, x: 1000, y: 1200 }, [room]).y).toBe(1200);
    // 돌리기: 네 번이면 제자리, 가운데는 그대로
    let r = base;
    for (let i = 0; i < 4; i++) r = rotateItem(r);
    expect(r).toEqual(base);
    const r1 = rotateItem(base);
    expect(r1.rot).toBe(90);
    expect(r1.x + 300).toBe(base.x + 900);
  });
});
