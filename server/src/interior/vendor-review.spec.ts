import { vendorScore } from './vendor-review.service';

describe('협력업체 점수', () => {
  it('평가가 없으면 직접 매긴 별점', () => {
    expect(
      vendorScore({ rating: 4, reviews: [], received: 0, issues: 0, as: 0 }),
    ).toMatchObject({
      score: 4,
      basis: 'rating',
      reviewAvg: null,
      issuePenalty: 0,
      asPenalty: 0,
    });
  });

  it('평가 평균 · 항목별 평균', () => {
    const s = vendorScore({
      rating: 2,
      reviews: [
        { schedule: 5, quality: 4, manner: 3 },
        { schedule: 3, quality: 5, manner: 4 },
      ],
      received: 0,
      issues: 0,
      as: 0,
    });
    expect(s).toMatchObject({
      score: 4,
      basis: 'review',
      reviews: 2,
      items: { schedule: 4, quality: 4.5, manner: 3.5 },
    });
  });

  it('입고 문제 · A/S 는 빼고, 1점 아래로는 안 간다', () => {
    // 4건 중 1건 문제 → 0.5, A/S 2건 → 0.5
    expect(
      vendorScore({ rating: 5, reviews: [], received: 4, issues: 1, as: 2 }),
    ).toMatchObject({
      score: 4,
      issuePenalty: 0.5,
      asPenalty: 0.5,
    });
    // 문제 비율 100% → 최대 1, A/S 10건 → 최대 1
    expect(
      vendorScore({ rating: 2, reviews: [], received: 2, issues: 2, as: 10 })
        .score,
    ).toBe(1);
  });
});
