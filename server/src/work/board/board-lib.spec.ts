import {
  cleanColors,
  cleanPrefs,
  dueOf,
  isOffDay,
  nextWorkDay,
  pushSpans,
  statusesOf,
} from './board-lib';

describe('쉬는 날', () => {
  it('일요일과 공휴일은 쉬는 날', () => {
    expect(isOffDay('2026-12-27')).toBe(true); // 일요일
    expect(isOffDay('2026-12-25')).toBe(true); // 성탄절(금)
    expect(isOffDay('2026-12-26')).toBe(false); // 토요일은 일한다
  });

  it('다음 작업일: 공휴일과 일요일이 이어져도 건너뛴다', () => {
    // 2027-02-06(토) 설 연휴 · 07(일) 설날 · 08(월) 연휴 · 09(화) 대체공휴일
    expect(nextWorkDay('2027-02-06')).toBe('2027-02-10');
    expect(nextWorkDay('2026-12-28')).toBe('2026-12-28');
  });
});

describe('뒤 공정 밀기', () => {
  const list = [
    { id: 'a', startDate: '2026-12-22', endDate: '2026-12-23' },
    { id: 'b', startDate: '2026-12-26', endDate: '2026-12-28' },
  ];

  it('뒤로 밀면 시작일이 쉬는 날에 걸리지 않고 기간은 그대로', () => {
    const r = pushSpans(list, 1);
    // 12-23 → 그대로 작업일
    expect(r[0]).toEqual({
      id: 'a',
      startDate: '2026-12-23',
      endDate: '2026-12-24',
    });
    // 12-27(일) → 12-28(월), 기간 2일 유지
    expect(r[1]).toEqual({
      id: 'b',
      startDate: '2026-12-28',
      endDate: '2026-12-30',
    });
  });

  it('공휴일에 걸려도 다음 작업일로', () => {
    // 12-24 + 1 = 12-25(성탄절) → 12-26(토)
    const r = pushSpans(
      [{ id: 'c', startDate: '2026-12-24', endDate: '2026-12-24' }],
      1,
    );
    expect(r[0].startDate).toBe('2026-12-26');
  });

  it('앞으로 당기면 날짜만 옮긴다', () => {
    const r = pushSpans(list, -2);
    expect(r[1]).toEqual({
      id: 'b',
      startDate: '2026-12-24',
      endDate: '2026-12-26',
    });
  });

  it('0일이면 그대로', () => {
    expect(pushSpans(list, 0)).toEqual(list);
  });
});

describe('체크리스트 마감', () => {
  const task = {
    id: 't',
    name: '목공',
    startDate: '2026-12-10',
    endDate: '2026-12-14',
  };
  const row = (o: Partial<Parameters<typeof dueOf>[0]>) => ({
    dueDate: null,
    dueTaskId: null,
    dueOffset: null,
    dueBase: null,
    ...o,
  });

  it('첫날 기준 · 마지막날 기준 연동', () => {
    expect(
      dueOf(row({ dueTaskId: 't', dueOffset: -1, dueBase: 'START' }), task),
    ).toBe('2026-12-09');
    expect(
      dueOf(row({ dueTaskId: 't', dueOffset: 1, dueBase: 'END' }), task),
    ).toBe('2026-12-15');
  });

  it('연동한 일정이 없으면 고정 날짜', () => {
    expect(
      dueOf(
        row({ dueTaskId: 'x', dueDate: new Date('2026-12-31T00:00:00Z') }),
        null,
      ),
    ).toBe('2026-12-31');
    expect(dueOf(row({}), null)).toBeNull();
  });
});

describe('설정 다듬기', () => {
  it('상태 키를 저장된 status 로 바꾼다', () => {
    expect(statusesOf('IN_PROGRESS,PLANNED')).toEqual([
      'STARTED',
      'IN_PROGRESS',
      'CONTRACTED',
    ]);
    expect(statusesOf('')).toBeNull();
    expect(statusesOf('NOPE')).toBeNull();
  });

  it('색 설정: 모르는 값은 기본값, 범위 밖 번호는 버린다', () => {
    const c = cleanColors({
      style: 'XX',
      trades: { 목공: 3, 타일: 99 },
      office: -1,
    });
    expect(c.style).toBe('SOFT');
    expect(c.trades).toEqual({ 목공: 3 });
    expect(c.office).toBe(7);
  });

  it('보기 설정: 아는 칸만, 글씨 크기는 범위 안으로', () => {
    expect(
      cleanPrefs({
        font: 30,
        weekStart: 1,
        hack: true,
        states: ['IN_PROGRESS', 'X'],
      }),
    ).toEqual({
      font: 16,
      weekStart: 1,
      states: ['IN_PROGRESS'],
    });
  });
});
