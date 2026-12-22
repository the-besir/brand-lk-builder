import { payDueOf } from '@the-besir/shared';
import { payState } from './payables.service';

describe('협력업체 지급 예정일', () => {
  it('결제 조건대로 날짜를 정한다', () => {
    expect(payDueOf('2026-12-22')).toBe('2026-12-22');
    expect(payDueOf('2026-12-22', 'ON_ORDER')).toBe('2026-12-22');
    expect(payDueOf('2026-12-28', 'DAYS_7')).toBe('2027-01-04');
    expect(payDueOf('2026-12-22', 'DAYS_30')).toBe('2027-01-21');
    expect(payDueOf('2026-12-31', 'MONTH_END_10')).toBe('2027-01-10');
    expect(payDueOf('2026-01-31', 'MONTH_END_25')).toBe('2026-02-25');
  });

  it('오늘 기준으로 밀림 · 오늘 · 이번 주 · 이번 달 · 나중을 나눈다', () => {
    const t = '2026-12-22';
    expect(payState('2026-12-21', t)).toBe('OVERDUE');
    expect(payState('2026-12-22', t)).toBe('TODAY');
    expect(payState('2026-12-29', t)).toBe('WEEK');
    expect(payState('2026-12-31', t)).toBe('MONTH');
    expect(payState('2027-01-01', t)).toBe('LATER');
  });
});
