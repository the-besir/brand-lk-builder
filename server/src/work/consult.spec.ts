import { exampleSummary } from './consult.service';

describe('exampleSummary', () => {
  it('공정 문장과 할 일 · 날짜를 뽑는다', () => {
    const s = exampleSummary(
      '고객과 통화함. 목공은 붙박이장 깊이 550으로. 타일 색은 12월 31일까지 정하기로 함.',
    );
    expect(s.trades.map((t) => t.trade)).toEqual(
      expect.arrayContaining(['목공']),
    );
    expect(s.todos).toHaveLength(1);
    expect(s.todos[0].date).toMatch(/^\d{4}-12-31$/);
  });

  it('해를 안 적은 지난 날짜는 내년으로 본다', () => {
    const s = exampleSummary('견적은 1/1까지 보내기로 함.');
    const today = new Date(Date.now() + 9 * 3600_000)
      .toISOString()
      .slice(0, 10);
    expect(s.todos[0].date! >= today).toBe(true);
  });

  it('공정도 할 일도 없으면 빈 목록', () => {
    const s = exampleSummary('안부 인사만 나눔');
    expect(s.trades).toEqual([]);
    expect(s.todos).toEqual([]);
    expect(s.text).toBe('안부 인사만 나눔');
  });
});
