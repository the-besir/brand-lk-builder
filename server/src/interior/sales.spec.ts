import {
  buildSales,
  leadPath,
  staleLeads,
  type SalesLead,
} from './sales.service';

const base = (o: Partial<SalesLead>): SalesLead => ({
  id: 'x',
  name: '손님',
  siteName: null,
  source: '인스타',
  status: 'NEW',
  received: '2026-12-01',
  areaPyeong: null,
  managerId: null,
  events: [],
  logs: [],
  estimates: [],
  projects: [],
  ...o,
});
const names = new Map([
  ['m1', '김담당'],
  ['m2', '이담당'],
]);

describe('영업 현황', () => {
  it('단계 · 걸린 날: 첫 연락, 견적, 계약', () => {
    const p = leadPath(
      base({
        status: 'CONTRACTED',
        logs: ['2026-12-02'],
        events: [
          { to: 'APPOINTMENT', at: '2026-12-03' },
          { to: 'QUOTED', at: '2026-12-08' },
        ],
        estimates: [
          {
            date: '2026-12-07',
            status: 'SENT',
            updated: '2026-12-07',
            viewed: null,
          },
        ],
        projects: [{ contracted: '2026-12-15', amount: 30_000_000 }],
      }),
    );
    expect(p).toMatchObject({
      contracted: true,
      consulted: true,
      quoted: true,
      firstContact: '2026-12-02',
      quotedOn: '2026-12-07',
      contractedOn: '2026-12-15',
      amount: 30_000_000,
    });
    // 작성 중 견적만 있으면 견적 단계가 아니다
    expect(
      leadPath(
        base({
          estimates: [
            {
              date: '2026-12-02',
              status: 'DRAFT',
              updated: '2026-12-02',
              viewed: null,
            },
          ],
        }),
      ).quoted,
    ).toBe(false);
  });

  it('연락 끊김: 단계별 날수, 계약 · 보류는 빠짐, 견적 본 날', () => {
    const today = '2026-12-20';
    const leads = [
      base({ id: 'n1', status: 'NEW', received: '2026-12-19' }), // 1일 → 끊김
      base({ id: 'n2', status: 'NEW', received: '2026-12-20' }), // 오늘 → 아님
      base({
        id: 'q1',
        status: 'QUOTED',
        managerId: 'm1',
        events: [{ to: 'QUOTED', at: '2026-12-14' }],
        estimates: [
          {
            date: '2026-12-14',
            status: 'SENT',
            updated: '2026-12-14',
            viewed: '2026-12-16',
          },
        ],
      }), // 6일
      base({ id: 'q2', status: 'QUOTED', logs: ['2026-12-17'] }), // 3일 → 아님
      base({ id: 'a1', status: 'APPOINTMENT', logs: ['2026-12-13'] }), // 7일 → 끊김
      base({ id: 'h', status: 'ON_HOLD' }),
      base({
        id: 'c',
        status: 'QUOTED',
        projects: [{ contracted: '2026-12-01', amount: 1 }],
      }),
    ];
    const s = staleLeads(leads, today, names);
    expect(s.map((x) => x.id)).toEqual(['a1', 'q1', 'n1']);
    const q1 = s.find((x) => x.id === 'q1')!;
    expect(q1).toMatchObject({
      days: 6,
      limit: 5,
      viewed: '2026-12-16',
      manager: '김담당',
      lastWhat: '상태 → 견적 발송',
    });
  });

  it('담당자별 · 평수대 · 놓친 단계 · 중앙값', () => {
    const cohort = [
      base({
        id: '1',
        managerId: 'm1',
        areaPyeong: 32,
        status: 'CONTRACTED',
        logs: ['2026-12-02'],
        events: [{ to: 'QUOTED', at: '2026-12-05' }],
        projects: [{ contracted: '2026-12-11', amount: 40_000_000 }],
      }),
      base({
        id: '2',
        managerId: 'm1',
        areaPyeong: 24,
        status: 'ON_HOLD',
        events: [
          { to: 'QUOTED', at: '2026-12-09' },
          { to: 'ON_HOLD', at: '2026-12-12' },
        ],
      }),
      base({
        id: '3',
        managerId: 'm2',
        areaPyeong: 40,
        status: 'ON_HOLD',
        events: [{ to: 'ON_HOLD', at: '2026-12-02' }],
      }),
      base({ id: '4', status: 'NEW' }),
    ];
    const r = buildSales(cohort, cohort, '2026-12-20', names);
    expect(r.total).toMatchObject({
      leads: 4,
      quoted: 2,
      contracted: 1,
      hold: 2,
      amount: 40_000_000,
      open: 1,
      stale: 1,
    });
    const m1 = r.managers.find((m) => m.managerId === 'm1')!;
    expect(m1).toMatchObject({
      name: '김담당',
      leads: 2,
      quoted: 2,
      contracted: 1,
      hold: 1,
    });
    expect(r.managers[0].managerId).toBe('m1');
    expect(r.lost).toEqual([
      { stage: 'NEW', label: '신규 문의', count: 1 },
      { stage: 'QUOTED', label: '견적 발송', count: 1 },
    ]);
    expect(r.bands.map((b) => [b.key, b.leads, b.contracted])).toEqual([
      ['~24', 1, 0],
      ['25-34', 1, 1],
      ['35-44', 1, 0],
      ['none', 1, 0],
    ]);
    // 견적까지: 4일(12-05) · 8일(12-09) → 6, 견적→계약 6일, 문의→계약 10일
    expect(r.speed).toMatchObject({ quote: 6, close: 6, all: 10 });
  });
});
