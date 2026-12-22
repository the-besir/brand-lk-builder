import { punchLine, punchSummary } from './punch.service';

describe('손볼 곳', () => {
  it('한 줄 글', () => {
    expect(
      punchLine({ no: 3, location: '욕실', content: '실리콘 재시공' }),
    ).toBe('#3 욕실 · 실리콘 재시공');
    expect(punchLine({ no: 1, location: '', content: '문 소리' })).toBe(
      '#1 문 소리',
    );
  });

  it('남은 · 처리 · 늦음', () => {
    expect(
      punchSummary(
        [
          { status: 'OPEN', dueDate: '2026-12-20' },
          { status: 'OPEN', dueDate: '2026-12-23' },
          { status: 'OPEN', dueDate: null },
          { status: 'DONE', dueDate: '2026-12-01' },
        ],
        '2026-12-23',
      ),
    ).toEqual({ total: 4, open: 3, done: 1, late: 1 });
  });
});
