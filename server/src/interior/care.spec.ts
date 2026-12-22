import { careDues, warrantyEnd, warrantyRows } from '@the-besir/shared';

describe('사후 관리 날짜', () => {
  it('1년 · 2년 보증이 다 있으면 연락 셋', () => {
    const w = warrantyRows(['목공', '욕실', '도배'], '2026-12-22');
    expect(careDues('2026-12-22', w)).toEqual([
      { kind: 'call.1m', dueOn: '2027-01-21', until: null },
      { kind: 'visit.1y', dueOn: '2027-11-22', until: '2027-12-22' },
      { kind: 'end.2y', dueOn: '2028-11-22', until: '2028-12-22' },
    ]);
  });
  it('2년 공종이 없으면 2년 안내는 없다', () => {
    const w = warrantyRows(['도배', '바닥'], '2026-03-01');
    expect(careDues('2026-03-01', w).map((d) => d.kind)).toEqual([
      'call.1m',
      'visit.1y',
    ]);
  });
  it('공종이 없으면 일반 · 설비 두 줄', () => {
    expect(warrantyRows([], '2026-01-10').map((w) => w.years)).toEqual([2, 1]);
  });
  it('2월 29일 준공은 평년이면 2월 28일까지', () => {
    expect(warrantyEnd('2028-02-29', '도배')).toBe('2029-02-28');
    expect(warrantyEnd('2028-02-29', '설비')).toBe('2030-02-28');
    expect(warrantyEnd('2024-02-29', '도배')).toBe('2025-02-28');
  });
});
