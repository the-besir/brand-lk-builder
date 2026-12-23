import { designQty } from '@the-besir/shared';
import { planToDesign } from './design-plan';

describe('planToDesign', () => {
  // Claude 가 조금 작게(0.9배) 읽은 59㎡ 집 + 발코니
  const raw = {
    rooms: [
      {
        name: '거실',
        kind: 'living',
        pts: [
          [100, 100],
          [4600, 100],
          [4600, 4600],
          [100, 4600],
        ],
      },
      {
        name: '침실1',
        kind: 'bed',
        pts: [
          [4600, 100],
          [7300, 100],
          [7300, 3700],
          [4600, 3700],
        ],
      },
      {
        name: '욕실',
        kind: 'bath',
        pts: [
          [4600, 3700],
          [7300, 3700],
          [7300, 4600],
          [4600, 4600],
        ],
      },
      {
        name: '발코니',
        kind: 'balcony',
        pts: [
          [100, 4600],
          [7300, 4600],
          [7300, 5900],
          [100, 5900],
        ],
      },
      {
        name: '이상한 것',
        kind: 'living',
        pts: [
          [0, 0],
          [1, 1],
        ],
      },
    ],
    openings: [
      { kind: 'door', x: 4610, y: 2000, w: 900 },
      { kind: 'slide', x: 2300, y: 4590, w: 2400 },
      { kind: 'window', x: 99999, y: 99999, w: 1000 },
    ],
    note: '치수 없음, 전용면적으로 맞춤',
  };

  it('전용면적에 맞춰 크기를 키우고 5cm 격자 · (0,0) 기준으로', () => {
    const { data, scaled, note } = planToDesign(raw, 40);
    expect(data.rooms).toHaveLength(4);
    expect(scaled).toBeGreaterThan(1);
    const q = designQty(data);
    expect(Math.abs(q.innerM2 - 40)).toBeLessThan(0.8);
    const xs = data.rooms.flatMap((r) => r.pts.flat());
    expect(Math.min(...xs)).toBe(0);
    expect(xs.every((v) => v % 50 === 0)).toBe(true);
    expect(note).toContain('전용면적');
  });

  it('문 · 창은 벽에 붙이고 먼 것은 버린다', () => {
    const { data } = planToDesign(raw, null);
    expect(data.openings.map((o) => o.kind).sort()).toEqual(['door', 'slide']);
    const door = data.openings.find((o) => o.kind === 'door')!;
    expect(door.x).toBe(4500);
  });

  it('문 · 창을 못 읽으면 자동 배치, 방이 없으면 실패', () => {
    const { data } = planToDesign({ ...raw, openings: [] }, null);
    expect(data.openings.length).toBeGreaterThan(0);
    expect(() => planToDesign({ rooms: [], openings: [] })).toThrow();
  });
});
