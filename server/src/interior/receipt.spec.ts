import { issueSummary, settleLine } from './receipt.service';

describe('자재 입고 확인', () => {
  it('정상인데 모자라면 부족, 다 받았으면 정상', () => {
    expect(settleLine({ ordered: 10, qty: 10, state: 'OK' }, 'a')).toBe('OK');
    expect(settleLine({ ordered: 10, qty: 12, state: 'OK' }, 'a')).toBe('OK');
    expect(settleLine({ ordered: 10, qty: 8, state: 'OK' }, 'a')).toBe('SHORT');
    expect(settleLine({ ordered: 10, qty: 9, state: 'DAMAGED' }, 'a')).toBe(
      'DAMAGED',
    );
  });

  it('문제라면서 다 받았다고 하거나 너무 많으면 거절', () => {
    expect(() =>
      settleLine({ ordered: 10, qty: 10, state: 'WRONG' }, 'a'),
    ).toThrow();
    expect(() =>
      settleLine({ ordered: 1, qty: 5000, state: 'OK' }, 'a'),
    ).toThrow();
  });

  it('문제 요약은 모자란 수량', () => {
    const l = (
      name: string,
      ordered: number,
      qty: number,
      state: 'OK' | 'SHORT' | 'DAMAGED',
    ) => ({
      ref: name,
      name,
      spec: null,
      unit: '박스',
      ordered,
      qty,
      state,
      note: null,
    });
    expect(
      issueSummary([
        l('타일', 10, 8, 'SHORT'),
        l('본드', 2, 2, 'OK'),
        l('줄눈', 3, 2, 'DAMAGED'),
      ]),
    ).toBe('타일 부족 2박스 · 줄눈 파손 1박스');
  });
});
