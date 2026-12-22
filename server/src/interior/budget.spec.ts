import { alertLine, buildBudget } from './budget.service';

const items = [
  { trade: '목공', qty: 1, cost: 1_000_000 },
  { trade: '타일', qty: 10, cost: 50_000 },
];

describe('현장 원가 경고', () => {
  it('공종 예산은 원가 × 1.1, 발주 요청까지 넣어 90% · 100% 를 본다', () => {
    const b = buildBudget({
      items,
      changes: [{ cost: 100_000 }],
      expenses: [
        { trade: '목공', amount: 1_000_000, status: 'REQUESTED' },
        { trade: '타일', amount: 600_000, status: 'PAID' },
        { trade: '도배', amount: 50_000, status: 'ORDERED' },
      ],
      labor: 0,
    });
    const by = Object.fromEntries(b.lines.map((l) => [l.key, l]));
    expect(by['목공']).toMatchObject({
      planned: 1_100_000,
      committed: 1_000_000,
      spent: 0,
      pct: 91,
      level: 'WARN',
    });
    expect(by['타일']).toMatchObject({
      planned: 550_000,
      level: 'OVER',
      pct: 109,
    });
    expect(by['도배'].level).toBe('NOBUDGET');
    expect(by['기타·관리']).toMatchObject({
      planned: 110_000,
      committed: 0,
      level: 'OK',
    });
    expect(b.total.planned).toBe(1_760_000);
  });

  it('인건비는 전체에만, 견적 원가가 없으면 경고 안 함', () => {
    const b = buildBudget({
      items,
      changes: [],
      expenses: [],
      labor: 1_500_000,
    });
    expect(b.total.level).toBe('WARN');
    const none = buildBudget({
      items: [{ trade: '목공', qty: 1, cost: 0 }],
      changes: [],
      expenses: [{ trade: '목공', amount: 1, status: 'PAID' }],
      labor: 0,
    });
    expect(none.plan).toBe(false);
    expect(
      none.lines.every((l) => l.level === 'OK') && none.total.level === 'OK',
    ).toBe(true);
  });

  it('알림 문구', () => {
    expect(
      alertLine({
        key: '타일',
        label: '타일',
        planned: 550_000,
        spent: 0,
        committed: 600_000,
        pct: 109,
        level: 'OVER',
      }),
    ).toBe('타일 초과 109% (60만/55만)');
    expect(
      alertLine({
        key: '도배',
        label: '도배',
        planned: 0,
        spent: 0,
        committed: 50_000,
        pct: null,
        level: 'NOBUDGET',
      }),
    ).toBe('도배 견적에 없는 지출 5만');
  });
});
