import { punchDue, taskState, todoCount, working } from './today.service';

describe('오늘 현장', () => {
  const today = '2026-12-23';

  it('공정: 늦음 · 오늘 · 내일 시작만 보인다', () => {
    const t = (startDate: string, endDate: string, done = false) =>
      taskState({ startDate, endDate, done }, today);
    expect(t('2026-12-20', '2026-12-22')).toBe('late');
    expect(t('2026-12-20', '2026-12-23')).toBe('today');
    expect(t('2026-12-23', '2026-12-26')).toBe('today');
    expect(t('2026-12-24', '2026-12-26')).toBe('tomorrow');
    expect(t('2026-12-25', '2026-12-26')).toBeNull();
    expect(t('2026-12-20', '2026-12-22', true)).toBeNull();
  });

  it('손볼 곳: 기한 있는 남은 것만, 모레부터는 안 보인다', () => {
    const p = (dueDate: string | null, status = 'OPEN') =>
      punchDue({ status, dueDate }, today);
    expect(p('2026-12-22')).toBe('late');
    expect(p(today)).toBe('today');
    expect(p('2026-12-24')).toBe('tomorrow');
    expect(p('2026-12-25')).toBeNull();
    expect(p(null)).toBeNull();
    expect(p('2026-12-22', 'DONE')).toBeNull();
  });

  it('일지는 공사 중이거나 착공일이 지난 현장만', () => {
    expect(working({ status: 'IN_PROGRESS', startDate: null }, today)).toBe(
      true,
    );
    expect(
      working({ status: 'CONTRACTED', startDate: '2026-12-23' }, today),
    ).toBe(true);
    expect(
      working({ status: 'CONTRACTED', startDate: '2026-12-28' }, today),
    ).toBe(false);
    expect(working({ status: 'CONTRACTED', startDate: null }, today)).toBe(
      false,
    );
  });

  it('할 일 수: 내일 것과 필요일이 내일인 입고는 빼고 센다', () => {
    expect(
      todoCount(
        {
          tasks: [{ state: 'late' }, { state: 'today' }, { state: 'tomorrow' }],
          logNeeded: true,
          receipts: [
            { needBy: null },
            { needBy: today },
            { needBy: '2026-12-24' },
          ],
          punch: [{ due: 'late' }, { due: 'tomorrow' }],
          reviews: [{}],
        },
        today,
      ),
    ).toBe(2 + 1 + 2 + 1 + 1);
    expect(
      todoCount(
        {
          tasks: [],
          logNeeded: false,
          receipts: null,
          punch: [],
          reviews: null,
        },
        today,
      ),
    ).toBe(0);
  });
});
