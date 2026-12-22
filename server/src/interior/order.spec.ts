import { orderAmount, orderTitle } from './order.service';

describe('견적으로 발주 만들기', () => {
  it('금액은 수량 × 원가 × 1.1 (반올림)', () => {
    expect(orderAmount([])).toBe(0);
    expect(
      orderAmount([
        { qty: 35.2, cost: 120000 },
        { qty: 1, cost: 700000 },
      ]),
    ).toBe(Math.round((35.2 * 120000 + 700000) * 1.1));
  });

  it('품목 이름은 공종 · 첫 줄 외 n건, 100자 넘으면 자른다', () => {
    expect(orderTitle('목공', [{ name: '천장' }])).toBe('목공 발주 · 천장');
    expect(
      orderTitle('목공', [
        { name: '천장' },
        { name: '벽체' },
        { name: '문틀' },
      ]),
    ).toBe('목공 발주 · 천장 외 2건');
    expect(orderTitle('목공', [{ name: 'ㄱ'.repeat(200) }])).toHaveLength(100);
  });
});
