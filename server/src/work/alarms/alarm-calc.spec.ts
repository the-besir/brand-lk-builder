import {
  alertGroupOf,
  beforeLabel,
  fireAt,
  isDue,
  kstAt,
  kstYmd,
  startLabel,
} from './alarm-calc';

const t = (s: string) => new Date(s);

describe('alarm-calc', () => {
  it('한국 시각으로 시작 시각을 만들고, 시간이 없으면 오전 9시', () => {
    expect(kstAt('2026-12-28', '14:30').toISOString()).toBe(
      '2026-12-28T05:30:00.000Z',
    );
    expect(kstAt('2026-12-28', null).toISOString()).toBe(
      '2026-12-28T00:00:00.000Z',
    );
    expect(kstAt('2026-12-28', '25:00').toISOString()).toBe(
      '2026-12-28T00:00:00.000Z',
    );
  });

  it('한국 날짜는 자정을 넘으면 다음 날', () => {
    expect(kstYmd(t('2026-12-28T14:59:00Z'))).toBe('2026-12-28');
    expect(kstYmd(t('2026-12-28T15:00:00Z'))).toBe('2026-12-29');
  });

  it('알림 키마다 시작보다 앞선 시각', () => {
    const start = kstAt('2026-12-29', '10:00');
    expect(fireAt(start, 'AT')).toEqual(start);
    expect(fireAt(start, 'H1_30')?.toISOString()).toBe(
      '2026-12-28T23:30:00.000Z',
    );
    expect(fireAt(start, 'D1')?.toISOString()).toBe('2026-12-28T01:00:00.000Z');
    expect(fireAt(start, 'NOPE')).toBeNull();
    expect(fireAt(start, null)).toBeNull();
  });

  it('보낼 시각이 지나고 30분 안, 시작 전일 때만 보낸다', () => {
    const start = kstAt('2026-12-29', '10:00'); // 01:00Z
    // 1시간 전 = 00:00Z
    expect(isDue(start, 'H1', t('2026-12-28T23:59:00Z'))).toBe(false);
    expect(isDue(start, 'H1', t('2026-12-29T00:00:00Z'))).toBe(true);
    expect(isDue(start, 'H1', t('2026-12-29T00:29:00Z'))).toBe(true);
    expect(isDue(start, 'H1', t('2026-12-29T00:30:00Z'))).toBe(false);
    // 10분 전 = 00:50Z, 시작(01:00Z)이 지나면 보내지 않는다
    expect(isDue(start, 'M10', t('2026-12-29T00:55:00Z'))).toBe(true);
    expect(isDue(start, 'M10', t('2026-12-29T01:00:00Z'))).toBe(false);
    // 정시는 시작 뒤 30분까지
    expect(isDue(start, 'AT', t('2026-12-29T01:20:00Z'))).toBe(true);
    expect(isDue(start, 'AT', t('2026-12-29T01:30:00Z'))).toBe(false);
    // 하루 전
    expect(isDue(start, 'D1', t('2026-12-28T01:05:00Z'))).toBe(true);
    expect(isDue(start, 'D1', t('2026-12-28T02:00:00Z'))).toBe(false);
  });

  it('문구', () => {
    expect(beforeLabel('AT')).toBe('지금');
    expect(beforeLabel('M10')).toBe('10분 뒤');
    expect(beforeLabel('H1_30')).toBe('1시간 30분 뒤');
    expect(beforeLabel('H2')).toBe('2시간 뒤');
    expect(beforeLabel('D1')).toBe('내일');
    expect(startLabel(kstAt('2026-12-28', '14:05'))).toBe(
      '12월 28일 (월) 오후 2:05',
    );
    expect(startLabel(kstAt('2026-12-28', '00:00'))).toBe(
      '12월 28일 (월) 오전 12:00',
    );
  });

  it('알림 종류가 속한 묶음', () => {
    expect(alertGroupOf('schedule.reminder')).toBe('site');
    expect(alertGroupOf('office.reminder')).toBe('office');
    expect(alertGroupOf('approval.requested')).toBeNull();
  });
});
