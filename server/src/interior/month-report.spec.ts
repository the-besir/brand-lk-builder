import {
  buildMonth,
  monthDiff,
  monthRange,
  prevMonth,
  type MonthInput,
} from './month-report.service';

const base = (o: Partial<MonthInput> = {}): MonthInput => ({
  month: '2026-11',
  today: '2026-12-23',
  payments: [],
  expenses: [],
  vendorPaid: [],
  labor: [],
  stubs: [],
  payrollPaid: [],
  projects: {},
  balances: {
    receivable: 0,
    receivableOverdue: 0,
    owed: 0,
    owedOverdue: 0,
    payrollUnpaid: 0,
  },
  events: { contracts: [], completed: [], leads: 0 },
  ...o,
});

describe('월마감 리포트', () => {
  it('달 범위 · 앞 달', () => {
    expect(monthRange('2026-02')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(monthRange('2028-02').to).toBe('2028-02-29');
    expect(monthRange('2026-12').to).toBe('2026-12-31');
    expect(() => monthRange('2026-13')).toThrow();
    expect(() => monthRange('2026-1')).toThrow();
    expect(prevMonth('2027-01')).toBe('2026-12');
    expect(prevMonth('2026-11')).toBe('2026-10');
  });

  it('입금 · 원가 · 현금 흐름 · 부가세 · 현장별', () => {
    const r = buildMonth(
      base({
        payments: [
          {
            amount: 11_000_000,
            projectId: 'a',
            evidence: 'TAX_INVOICE',
            method: '계좌이체',
          },
          {
            amount: 2_200_000,
            projectId: 'b',
            evidence: null,
            method: '계좌이체',
          },
        ],
        expenses: [
          // 세금계산서 파일 → 공제
          {
            amount: 3_300_000,
            projectId: 'a',
            trade: '목공',
            evidence: null,
            method: '계좌이체',
            fileKinds: ['세금계산서'],
          },
          // 간이영수증 → 공제 안 됨
          {
            amount: 110_000,
            projectId: 'a',
            trade: '목공',
            evidence: 'SIMPLE',
            method: '현금',
            fileKinds: [],
          },
          // 증빙 모름
          {
            amount: 550_000,
            projectId: 'b',
            trade: '타일',
            evidence: null,
            method: '계좌이체',
            fileKinds: [],
          },
        ],
        vendorPaid: [3_300_000],
        labor: [
          { projectId: 'a', amount: 500_000 },
          { projectId: null, amount: 200_000 },
        ],
        stubs: [
          { net: 3_000_000, paid: true },
          { net: 1_000_000, paid: false },
        ],
        payrollPaid: [3_000_000],
        projects: {
          a: {
            name: 'A현장',
            status: 'IN_PROGRESS',
            contract: 30_000_000,
            paid: 11_000_000,
            cost: 3_910_000,
            profit: 26_090_000,
            margin: 0.87,
          },
          b: {
            name: 'B현장',
            status: 'COMPLETED',
            contract: 1_000_000,
            paid: 2_200_000,
            cost: 1_550_000,
            profit: -550_000,
            margin: -0.55,
          },
        },
        events: {
          contracts: [{ name: 'C현장', amount: 40_000_000 }],
          completed: ['B현장'],
          leads: 7,
        },
      }),
    );
    expect(r.label).toBe('2026년 11월');
    expect(r.partial).toBe(false);
    expect(r.sales).toEqual({
      total: 13_200_000,
      count: 2,
      supply: 12_000_000,
      vat: 1_200_000,
    });
    expect(r.cost.expenses).toBe(3_960_000);
    expect(r.cost.labor).toBe(700_000);
    expect(r.cost.total).toBe(4_660_000);
    expect(r.cost.byTrade[0]).toEqual({ trade: '목공', amount: 3_410_000 });
    expect(r.cost.byTrade.find((t) => t.trade === '인건비(출역)')?.amount).toBe(
      700_000,
    );
    expect(r.cash).toEqual({
      in: 13_200_000,
      vendorPaid: 3_300_000,
      payrollPaid: 3_000_000,
      net: 6_900_000,
    });
    expect(r.vat.salesVat).toBe(1_200_000);
    expect(r.vat.inputVat).toBe(300_000);
    expect(r.vat.payable).toBe(900_000);
    expect(r.vat.lostVat).toBe(10_000 + 50_000);
    expect(r.payroll).toEqual({
      count: 2,
      total: 4_000_000,
      unpaid: 1_000_000,
    });
    const a = r.projects.find((p) => p.id === 'a')!;
    expect(a).toMatchObject({
      name: 'A현장',
      sales: 11_000_000,
      cost: 3_410_000 + 500_000,
    });
    expect(r.projects[0].id).toBe('a');
    expect(r.events.contractTotal).toBe(40_000_000);
    expect(r.warnings).toEqual(
      expect.arrayContaining([
        '입금 중 매출 증빙을 안 정한 것 1건',
        '원가 중 매입 증빙을 확인 못 한 것 1건',
        '이 달 급여 명세 중 아직 지급 안 한 것 1장',
        '현장을 안 정한 출역 200,000원 (현장 원가에 안 들어감)',
        'B현장: 지금까지 원가가 계약 금액보다 많아요',
      ]),
    );
  });

  it('진행 중인 달은 partial, 마감 뒤 바뀐 숫자', () => {
    const now = buildMonth(base({ month: '2026-12' }));
    expect(now.partial).toBe(true);
    expect(now.warnings).toContain(
      '아직 끝나지 않은 달이라 숫자가 바뀔 수 있어요',
    );
    const a = buildMonth(base());
    const b = buildMonth(
      base({
        payments: [
          { amount: 1000, projectId: 'x', evidence: 'CARD', method: '카드' },
        ],
      }),
    );
    expect(monthDiff(a, a)).toEqual([]);
    expect(monthDiff(a, b)).toEqual(['입금 0 → 1,000원']);
  });
});
