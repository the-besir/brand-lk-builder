import { designQty } from '@the-besir/shared';
import { doorFlags, openingDir, planToDesign } from './design-plan';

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

  it('문 기호(경첩 · 문짝 끝)대로 경첩 끝과 여는 쪽을 정한다', () => {
    const base = { ...raw, openings: [] as unknown[] };
    // 거실-침실1 사이 벽(x=4600) 위 문, 가운데 y=2000, 폭 900
    const door = (hinge: number[], leaf: number[]) =>
      planToDesign(
        {
          ...base,
          openings: [{ kind: 'door', x: 4600, y: 2000, w: 900, hinge, leaf }],
        },
        null,
      ).data.openings[0];
    const pick = (o: { swing?: boolean; hinge?: boolean }) => ({
      swing: !!o.swing,
      hinge: !!o.hinge,
    });
    // 네 가지가 모두 서로 달라야 한다 (위 · 아래 경첩 × 거실 · 침실 쪽으로 열림)
    const four = [
      door([4600, 1550], [3700, 1550]),
      door([4600, 1550], [5500, 1550]),
      door([4600, 2450], [3700, 2450]),
      door([4600, 2450], [5500, 2450]),
    ].map((o) => JSON.stringify(pick(o)));
    expect(new Set(four).size).toBe(4);
  });

  it('doorFlags: 편집기 그림 기준과 맞는다', () => {
    const o = { x: 1000, y: 0, w: 900 };
    const u = openingDir(o, [
      {
        pts: [
          [0, 0],
          [3000, 0],
          [3000, 3000],
          [0, 3000],
        ],
      },
    ]);
    expect(u).toEqual([1, 0]);
    // 편집기 기본: 경첩 a(왼쪽 끝 550,0), 문짝은 n=(0,1) 쪽(아래)
    expect(doorFlags(o, u, [550, 0], [550, 900])).toEqual({
      hinge: false,
      swing: false,
    });
    expect(doorFlags(o, u, [1450, 0], [1450, -900])).toEqual({
      hinge: true,
      swing: true,
    });
    // 문에서 먼 점은 버린다
    expect(doorFlags(o, u, [9000, 9000], [0, 0])).toBeNull();
  });
});
