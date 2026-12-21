import { dueNow } from './routines.service';

describe('루틴 시각', () => {
  it('정해진 시각부터 3시간 안에만 돈다', () => {
    expect(dueNow('07:30', '07:29')).toBe(false);
    expect(dueNow('07:30', '07:30')).toBe(true);
    expect(dueNow('07:30', '10:30')).toBe(true);
    expect(dueNow('07:30', '10:31')).toBe(false);
    expect(dueNow('수시', '10:00')).toBe(false);
  });
});
