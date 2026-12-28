import { exampleSummary, toSummary } from './consult.service';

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

describe('toSummary (AI 답 정리)', () => {
  it('모르는 공정 · 겹친 공정 · 틀린 날짜는 버리고 ai 로 표시한다', () => {
    const s = toSummary({
      text: '  거실 바닥 강마루로 정함  ',
      trades: [
        { trade: '목공', note: '붙박이장 깊이 550' },
        { trade: '목공', note: '겹침' },
        { trade: '우주공사', note: '없는 공정' },
        { trade: '타일', note: '' },
      ],
      todos: [
        { text: '타일 색 정하기', date: '2026-12-31' },
        { text: '견적 보내기', date: '12월 말' },
        { text: '', date: null },
      ],
    });
    expect(s.by).toBe('ai');
    expect(s.text).toBe('거실 바닥 강마루로 정함');
    expect(s.trades).toEqual([{ trade: '목공', note: '붙박이장 깊이 550' }]);
    expect(s.todos).toEqual([
      { text: '타일 색 정하기', date: '2026-12-31' },
      { text: '견적 보내기', date: null },
    ]);
  });

  it('모양이 틀린 답이면 빈 요약', () => {
    const s = toSummary('엉뚱한 답');
    expect(s.trades).toEqual([]);
    expect(s.todos).toEqual([]);
    expect(s.text).toBe('');
  });
});
