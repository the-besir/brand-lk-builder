import {
  templateLines,
  templateQty,
  type TemplateLine,
} from '@the-besir/shared';

const line = (o: Partial<TemplateLine>): TemplateLine => ({
  priceItemId: 'p',
  space: '공통',
  trade: '도배',
  name: '실크 도배',
  spec: null,
  unit: '평',
  basis: 'EA',
  qty: 1,
  price: 1000,
  ...o,
});

describe('견적 템플릿 줄', () => {
  it('평형 비례면 평형 × 수량, 아니면 수량 그대로', () => {
    expect(templateQty('PYEONG', 2.5, 34)).toBe(85);
    expect(templateQty('PYEONG', 0.333, 32)).toBe(10.66);
    expect(templateQty('PYEONG', 2.5, null)).toBe(2.5);
    expect(templateQty('EA', 3, 34)).toBe(3);
  });

  it('뺀 공종은 건너뛰고 단가표 id 를 붙인다', () => {
    const ls = templateLines(
      [
        line({ priceItemId: 'a', basis: 'PYEONG', qty: 2.5 }),
        line({ priceItemId: 'b', trade: '타일', unit: '식' }),
      ],
      30,
      ['타일'],
    );
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ priceItemId: 'a', qty: 75, price: 1000 });
  });
});
