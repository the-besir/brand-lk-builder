import { buildClose, type CloseInput } from './close.service';

const base: CloseInput = {
  name: '공정 현장',
  status: 'COMPLETED',
  contractAmount: 11_000_000,
  contractDate: new Date('2026-10-01T00:00:00Z'),
  completedOn: new Date('2026-12-20T00:00:00Z'),
  endDate: null,
  customer: '김손님',
  manager: '담당',
  estimate: {
    no: 'LK-2610-001',
    discountPct: 0,
    items: [
      { trade: '타일', qty: 10, price: 500_000, cost: 300_000 },
      { trade: '도배', qty: 1, price: 5_000_000, cost: 3_000_000 },
    ],
  },
  changes: [],
  paid: 11_000_000,
  expenses: [
    { trade: '타일', amount: 3_500_000, status: 'PAID' },
    { trade: '도배', amount: 3_000_000, status: 'PAID' },
  ],
  labor: 0,
  asCost: 0,
  asOpen: 0,
};

describe('마감 정산 계산', () => {
  it('견적 원가는 VAT 를 더해 실제 지출과 공종별로 비교한다', () => {
    const s = buildClose(base);
    expect(s.revenue.estimate).toBe(11_000_000);
    const tile = s.lines.find((l) => l.key === '타일')!;
    expect(tile.planned).toBe(3_300_000);
    expect(tile.actual).toBe(3_500_000);
    expect(s.cost.planned).toBe(6_600_000);
    expect(s.cost.actual).toBe(6_500_000);
    expect(s.profit.actual).toBe(4_500_000);
    expect(s.profit.planned).toBe(4_400_000);
    expect(s.profit.actualMargin).toBeCloseTo(4_500_000 / 11_000_000);
    expect(s.warnings).toEqual([]);
  });

  it('요청만 된 지출은 원가에서 빼고, 미결제 · 미수 · 견적 없음은 확인할 것으로 알린다', () => {
    const s = buildClose({
      ...base,
      estimate: null,
      paid: 10_000_000,
      expenses: [
        { trade: '타일', amount: 1_000_000, status: 'REQUESTED' },
        { trade: '없는공종', amount: 2_000_000, status: 'ORDERED' },
      ],
      labor: 300_000,
      asCost: 100_000,
      asOpen: 1,
    });
    expect(s.cost.actual).toBe(2_400_000);
    expect(s.cost.requested).toBe(1_000_000);
    expect(s.cost.unpaid).toBe(2_000_000);
    expect(s.lines.map((l) => l.key)).toEqual(['기타·관리', 'labor', 'as']);
    expect(s.cost.planned).toBeNull();
    expect(s.profit.planned).toBeNull();
    expect(s.warnings).toHaveLength(5);
    expect(s.revenue.outstanding).toBe(1_000_000);
  });

  it('합의된 변경 공사는 예상 매출 · 원가에 더한다', () => {
    const s = buildClose({
      ...base,
      contractAmount: 12_100_000,
      paid: 12_100_000,
      changes: [{ total: 1_100_000, cost: 500_000 }],
    });
    expect(s.revenue.changes).toBe(1_100_000);
    expect(s.lines.find((l) => l.key === 'change')!.planned).toBe(550_000);
    expect(s.cost.planned).toBe(7_150_000);
    expect(s.profit.planned).toBe(12_100_000 - 7_150_000);
  });

  it('견적에 원가가 비어 있으면 예상 비교를 하지 않고 알린다', () => {
    const s = buildClose({
      ...base,
      estimate: {
        ...base.estimate!,
        items: base.estimate!.items.map((i) => ({ ...i, cost: 0 })),
      },
    });
    expect(s.revenue.estimate).toBe(11_000_000);
    expect(s.cost.planned).toBeNull();
    expect(s.profit.planned).toBeNull();
    expect(s.lines.every((l) => l.planned === null)).toBe(true);
    expect(s.warnings.some((w) => w.includes('원가가 적혀 있지 않아'))).toBe(
      true,
    );
  });
});
