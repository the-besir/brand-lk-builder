import { SpendReportService } from './spend-report.service';
import {
  margin,
  pct,
  recurringDue,
  roundState,
  spendMoney,
  splitRounds,
  supplyOf,
  vatPart,
  workerGross,
} from './spend.lib';
import type { Rec } from './spend.store';

describe('지출 돈 셈', () => {
  it('부가세 포함이면 공급가 · 세액으로 나누고, 다른 구분은 세액이 없다', () => {
    expect(vatPart(110_000)).toEqual({ supply: 100_000, vat: 10_000 });
    expect(vatPart(110_000, '포함')).toEqual({ supply: 100_000, vat: 10_000 });
    expect(vatPart(50_000, '현금거래')).toEqual({ supply: 50_000, vat: 0 });
    expect(vatPart(50_000, '없음')).toEqual({ supply: 50_000, vat: 0 });
    expect(supplyOf(false, 110_000)).toBe(110_000);
    expect(supplyOf(true, 110_000)).toBe(100_000);
  });

  it('환불은 음수로 저장한다', () => {
    const m = spendMoney(
      { amount: 30_000, kind: '자재', refund: true },
      'create',
    );
    expect(m).toMatchObject({ stored: -30_000, gross: 30_000, tax: 0 });
  });

  it('인건비 3.3% 공제: 적은 금액이 총액이면 세금을 뗀다', () => {
    const m = spendMoney(
      { amount: 900_000, kind: '인건', deduct: 'tax33' },
      'create',
    );
    expect(m).toEqual({
      stored: 900_000,
      gross: 900_000,
      tax: 29_700,
      net: 870_300,
      deduct: 'tax33',
    });
  });

  it('세금 우리 부담(bear): 적은 금액이 실지급이고 총액을 올린다 (샘플 403,630)', () => {
    const m = spendMoney(
      { amount: 400_000, kind: '인건', deduct: 'employ09', bear: true },
      'create',
    );
    expect(m).toMatchObject({ stored: 403_630, tax: 3_630, net: 400_000 });
  });

  it('고칠 때는 총액에서 다시 뗀다 (bear 여도 총액이 들어온다)', () => {
    const m = spendMoney(
      { amount: 403_630, kind: '인건', deduct: 'employ09', bear: true },
      'edit',
    );
    expect(m.stored).toBe(403_630);
    expect(m.net).toBe(400_000);
    expect(m.tax).toBe(3_630);
  });

  it('인건이 아니면 공제를 무시한다', () => {
    const m = spendMoney(
      { amount: 100_000, kind: '자재', deduct: 'tax33' },
      'create',
    );
    expect(m).toMatchObject({ stored: 100_000, tax: 0, deduct: null });
  });

  it('작업자 지급 총액 = 일당 × 일수 + (식대 + 교통비) × 일수', () => {
    expect(
      workerGross({ days: 2, rate: 200_000, meal: 10_000, fare: 5_000 }),
    ).toBe(430_000);
  });

  it('회차 나누기: 1,000원 단위, 남는 돈은 마지막 회차', () => {
    const p = splitRounds(1_234_567, [0.3, 0.4, 0.3]);
    expect(p).toEqual([370_000, 493_000, 371_567]);
    expect(p.reduce((a, b) => a + b, 0)).toBe(1_234_567);
  });

  it('반복 지출: 밀린 회차와 다음 날, 말일 맞추기, 끝나는 날', () => {
    expect(
      recurringDue('2026-10-05', 'MONTHLY', 1, 5, '2026-12-27', null),
    ).toEqual({
      due: ['2026-10-05', '2026-11-05', '2026-12-05'],
      next: '2027-01-05',
    });
    expect(
      recurringDue('2026-01-31', 'MONTHLY', 1, 31, '2026-03-01', null),
    ).toEqual({
      due: ['2026-01-31', '2026-02-28'],
      next: '2026-03-31',
    });
    expect(
      recurringDue('2026-01-10', 'N_MONTHS', 3, 10, '2026-12-27', '2026-08-01'),
    ).toEqual({ due: ['2026-01-10', '2026-04-10', '2026-07-10'], next: null });
    expect(
      recurringDue('2027-02-01', 'YEARLY', 1, 1, '2026-12-27', null),
    ).toEqual({
      due: [],
      next: '2027-02-01',
    });
  });

  it('수금 회차 상태 · 비율', () => {
    expect(roundState(100, 100, '2026-01-01', '2026-12-27')).toBe('PAID');
    expect(roundState(100, 50, '2026-01-01', '2026-12-27')).toBe('OVERDUE');
    expect(roundState(100, 50, '2027-01-01', '2026-12-27')).toBe('PARTIAL');
    expect(roundState(100, 0, null, '2026-12-27')).toBe('DUE');
    expect(pct(16_380_000, 35_280_000)).toBe(46);
    expect(pct(1, 0)).toBeNull();
    expect(margin(29_799_000, 81_960_000)).toBe(36.4);
  });
});

describe('현장 정산 셈', () => {
  const svc = new SpendReportService(
    {} as never,
    {} as never,
    {} as never,
  ) as unknown as {
    core: (...a: unknown[]) => Record<string, unknown> & {
      trades: Record<string, unknown>[];
    };
  };
  const rec = (x: Partial<Rec>): Rec =>
    ({
      id: 'e',
      office: false,
      projectId: 'p',
      trade: '목공',
      kind: '자재',
      amount: 0,
      status: 'PAID',
      vatType: null,
      ...x,
    }) as Rec;
  const site = {
    id: 'p',
    name: '별빛아파트',
    status: 'IN_PROGRESS',
    colorKey: null,
    contractAmount: 11_000_000,
    contractDate: null,
    startDate: null,
    endDate: null,
    completedOn: null,
    leadId: null,
    manager: null,
    estimate: null,
    milestones: [
      {
        id: 'm1',
        label: '계약금',
        amount: 5_500_000,
        dueDate: new Date('2026-12-01T00:00:00Z'),
        payments: [
          { amount: 5_500_000, paidAt: new Date('2026-12-01T00:00:00Z') },
        ],
      },
      {
        id: 'm2',
        label: '잔금',
        amount: 5_500_000,
        dueDate: new Date('2026-12-20T00:00:00Z'),
        payments: [],
      },
    ],
    payDays: [{ units: 1, rate: 200_000 }],
  };
  const est = {
    basis: 'estimate',
    version: 1,
    disc: 0,
    items: [
      { trade: '목공', qty: 1, price: 3_000_000, cost: 2_000_000 },
      { trade: '타일', qty: 1, price: 1_000_000, cost: 700_000 },
    ],
  };
  const spends = [
    rec({ id: 'a', trade: '목공', amount: 2_200_000, status: 'PAID' }),
    rec({ id: 'b', trade: '목공', amount: 1_430_000, status: 'RECEIVED' }),
    rec({ id: 'c', trade: '타일', amount: 500_000, status: 'REQUESTED' }),
    rec({ id: 'd', trade: '', kind: '경비', amount: 110_000, status: 'PAID' }),
  ];

  it('실지출 · 지급 · 미지급 · 공정별 견적 대비', () => {
    const c = svc.core(site, est, spends, [], false, '2026-12-27');
    // 실지출 = 발주 요청 뺀 지출 + 출근부 인건비
    expect(c.spent).toBe(2_200_000 + 1_430_000 + 110_000 + 200_000);
    expect(c.paidOut).toBe(2_200_000 + 110_000 + 200_000);
    expect(c.unpaid).toBe(1_430_000);
    expect(c.requested).toBe(500_000);
    expect(c.budget).toBe(11_000_000);
    expect(c.left).toBe(11_000_000 - 3_940_000);
    expect(c.received).toBe(5_500_000);
    expect(c.receivable).toBe(5_500_000);
    expect(c.overdueRounds).toBe(1);
    const wood = c.trades.find((t) => t.trade === '목공')!;
    expect(wood).toMatchObject({
      estimate: 3_300_000,
      plan: 2_200_000,
      spent: 3_630_000,
      paid: 2_200_000,
      unpaid: 1_430_000,
      over: 330_000,
      planPct: 165,
    });
    expect(c.overCount).toBe(1);
    expect(c.misc).toEqual({ spent: 110_000, count: 1 });
  });

  it('공급가액 기준이면 부가세를 뺀다', () => {
    const c = svc.core(site, est, spends, [], true, '2026-12-27');
    expect(c.contract).toBe(10_000_000);
    const wood = c.trades.find((t) => t.trade === '목공')!;
    expect(wood.spent).toBe(2_000_000 + 1_300_000);
  });

  it('직접 적은 실행가가 견적 원가보다 먼저다', () => {
    const c = svc.core(
      site,
      est,
      spends,
      [
        {
          trade: '목공',
          plan: 4_000_000,
          text: null,
          tags: [],
          at: new Date(),
          by: null,
        },
      ],
      false,
      '2026-12-27',
    );
    const wood = c.trades.find((t) => t.trade === '목공')!;
    expect(wood).toMatchObject({ plan: 4_000_000, planSet: true, planPct: 91 });
  });
});
