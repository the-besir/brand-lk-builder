import {
  addMonths,
  leaveGrant,
  leaveUse,
  occurrences,
  workDays,
} from './office-calc';

describe('office-calc', () => {
  it('반복 없는 일정은 기간이 걸치면 하나', () => {
    const r = {
      date: '2026-12-30',
      endDate: '2027-01-02',
      repeat: null,
      repeatUntil: null,
    };
    expect(occurrences(r, '2027-01-01', '2027-01-31')).toEqual(['2026-12-30']);
    expect(occurrences(r, '2027-01-03', '2027-01-31')).toEqual([]);
  });

  it('매주 반복은 끝나는 날까지 펼친다', () => {
    const r = {
      date: '2026-12-21',
      endDate: null,
      repeat: 'WEEKLY',
      repeatUntil: '2027-01-04',
    };
    expect(occurrences(r, '2026-12-01', '2027-02-01')).toEqual([
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
    ]);
  });

  it('매월 반복은 없는 날이면 그 달 마지막 날', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    const r = {
      date: '2027-01-31',
      endDate: null,
      repeat: 'MONTHLY',
      repeatUntil: '2027-04-30',
    };
    expect(occurrences(r, '2027-02-01', '2027-03-31')).toEqual([
      '2027-02-28',
      '2027-03-31',
    ]);
  });

  it('기간 연차는 일하는 날만 센다', () => {
    // 2027-01-01(금, 신정) ~ 01-04(월): 일하는 날은 월요일 하루
    expect(workDays('2027-01-01', '2027-01-04')).toBe(1);
    expect(leaveUse(1, '2027-01-01', '2027-01-04', 2027)).toBe(1);
    expect(leaveUse(0.5, '2026-12-23', null, 2026)).toBe(0.5);
    expect(leaveUse(0.5, '2026-12-23', null, 2027)).toBe(0);
  });

  it('부여 일수: 직접 정한 값 · 회계연도 · 입사일', () => {
    expect(leaveGrant('FISCAL', null, 2026, null).granted).toBe(15);
    expect(leaveGrant('FISCAL', null, 2026, 12)).toEqual({
      granted: 12,
      manual: true,
      needJoin: false,
    });
    expect(leaveGrant('JOIN', null, 2026, null)).toEqual({
      granted: 0,
      manual: false,
      needJoin: true,
    });
    expect(leaveGrant('MANUAL', '2020-01-01', 2026, null).granted).toBe(0);
  });
});
