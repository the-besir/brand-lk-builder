import {
  cleanDesign,
  designLines,
  designQty,
  presetDesign,
  presetForPyeong,
  qtyFor,
  roomQty,
} from '@the-besir/shared';
import { designTrade } from './design.service';

describe('3D 상담 스튜디오 평면', () => {
  it('cleanDesign: 모르는 칸 · 범위 밖 값 · 겹치는 id 를 다듬는다', () => {
    const d = cleanDesign({
      rooms: [
        {
          id: 'a',
          name: '  ',
          kind: 'zzz',
          w: 10,
          d: 99999,
          h: 100,
          floor: { color: 'red', materialId: 5 },
        },
        {
          id: 'a',
          name: '거실',
          kind: 'living',
          x: 1.4,
          w: 4000,
          d: 5000,
          wall: { color: '#ABCDEF' },
        },
      ],
      items: [{ kind: 'sofa', rot: 45 }, { kind: 'rocket' }],
      extra: 1,
    });
    expect(d.rooms[0]).toMatchObject({
      id: 'a',
      name: '기타',
      kind: 'etc',
      w: 300,
      d: 30000,
      h: 1800,
    });
    expect(d.rooms[0].floor).toEqual({ materialId: null, color: '#c8c2b8' });
    expect(d.rooms[1].id).toBe('ax');
    expect(d.rooms[1].x).toBe(1);
    expect(d.rooms[1].wall.color).toBe('#abcdef');
    expect(d.items).toHaveLength(1);
    expect(d.items[0]).toMatchObject({ kind: 'sofa', w: 2200, rot: 0 });
    expect(cleanDesign(null)).toEqual({ rooms: [], items: [] });
  });

  it('roomQty · qtyFor: 면적 · 둘레 · 평 · 롤, 모르는 단위는 1 + guess', () => {
    const r = { w: 4000, d: 5000, h: 2300 };
    expect(roomQty(r)).toEqual({
      floorM2: 20,
      ceilingM2: 20,
      wallM2: 41.4,
      perimeterM: 18,
      pyeong: 6.05,
    });
    expect(qtyFor('㎡', 'floor', r)).toEqual({ qty: 20, guess: false });
    expect(qtyFor('평', 'floor', r)).toEqual({ qty: 6.1, guess: false });
    expect(qtyFor('m', 'wall', r)).toEqual({ qty: 18, guess: false });
    expect(qtyFor('롤', 'wall', r)).toEqual({ qty: 3, guess: false });
    expect(qtyFor('박스', 'floor', r)).toEqual({ qty: 1, guess: true });
  });

  it('designLines: 마감재 고른 면만 공간 · 공종 · 수량으로', () => {
    const d = presetDesign('p24');
    const living = d.rooms.find((r) => r.name === '거실')!;
    living.floor.materialId = 'm1';
    living.wall.materialId = 'm2';
    living.ceiling.materialId = 'gone';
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
      ],
      designTrade,
    );
    expect(lines).toHaveLength(2);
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
      qty: 3,
    });
  });

  it('기본 배치: 평형으로 고르고, 발코니는 집 면적에서 뺀다', () => {
    expect(presetForPyeong(null)).toBe('p32');
    expect(presetForPyeong(24)).toBe('p24');
    expect(presetForPyeong(34)).toBe('p32');
    expect(presetForPyeong(48)).toBe('p45');
    const q24 = designQty(presetDesign('p24'));
    const q32 = designQty(presetDesign('p32'));
    const q45 = designQty(presetDesign('p45'));
    expect(q24.innerM2).toBeGreaterThan(50);
    expect(q24.innerM2).toBeLessThan(q32.innerM2);
    expect(q32.innerM2).toBeLessThan(q45.innerM2);
    expect(q32.floorM2 - q32.innerM2).toBeCloseTo(11.3 * 1.5, 1);
    expect(presetDesign('empty').rooms).toHaveLength(0);
  });

  it('designTrade: 모르는 분류는 기타·관리', () => {
    expect(designTrade('조명')).toBe('조명기구');
    expect(designTrade('없는분류')).toBe('기타·관리');
  });
});
