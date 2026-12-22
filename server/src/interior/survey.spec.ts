import { cleanAnswer } from './survey.service';

describe('만족도 조사', () => {
  const trades = ['목공', '도배'];
  it('별점 1~5 정수만', () => {
    expect(() => cleanAnswer({ score: 0 }, trades)).toThrow();
    expect(() => cleanAnswer({ score: 6 }, trades)).toThrow();
    expect(() => cleanAnswer({ score: 3.5 }, trades)).toThrow();
  });
  it('공종은 이 현장 것만 한 번씩, 낮은 점수 표시', () => {
    const a = cleanAnswer(
      {
        score: 3,
        trades: [
          { trade: '목공', score: 2 },
          { trade: '목공', score: 5 },
          { trade: '타일', score: 4 },
          { trade: '도배', score: 9 },
        ],
        good: '  ',
        improve: ' 마감이 아쉬워요 ',
      },
      trades,
    );
    expect(a).toMatchObject({
      score: 3,
      low: true,
      good: null,
      improve: '마감이 아쉬워요',
    });
    expect(a.trades).toEqual([{ trade: '목공', score: 2 }]);
    expect(cleanAnswer({ score: 4 }, trades).low).toBe(false);
  });
});
