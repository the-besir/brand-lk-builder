import {
  purchaseEvidenceOf,
  salesEvidenceOf,
  vatQuarter,
  vatSplit,
} from '@the-besir/shared';

describe('부가세 계산', () => {
  it('VAT 포함 금액을 공급가 · 세액으로 나눈다', () => {
    expect(vatSplit(11_000_000)).toEqual({
      supply: 10_000_000,
      vat: 1_000_000,
    });
    const x = vatSplit(1_234_567);
    expect(x.supply + x.vat).toBe(1_234_567);
    expect(x.supply).toBe(1_122_334);
  });

  it('분기 범위 · 신고 마감 · 이름', () => {
    expect(vatQuarter(2026, 1)).toMatchObject({
      from: '2026-01-01',
      to: '2026-03-31',
      due: '2026-04-25',
    });
    expect(vatQuarter(2026, 1).label).toContain('1기 예정');
    expect(vatQuarter(2026, 2).label).toContain('1기 확정');
    expect(vatQuarter(2026, 4)).toMatchObject({
      to: '2026-12-31',
      due: '2027-01-25',
    });
    expect(vatQuarter(2024, 1).to).toBe('2024-03-31');
  });

  it('증빙 기본값: 직접 정한 것 > 세금계산서 첨부 > 카드', () => {
    expect(salesEvidenceOf(null, '카드')).toBe('CARD');
    expect(salesEvidenceOf(null, '계좌이체')).toBeNull();
    expect(salesEvidenceOf('TAX_INVOICE', '카드')).toBe('TAX_INVOICE');
    expect(purchaseEvidenceOf(null, null, ['영수증', '세금계산서'])).toBe(
      'TAX_INVOICE',
    );
    expect(purchaseEvidenceOf(null, '카드', [])).toBe('CARD');
    expect(purchaseEvidenceOf(null, '계좌이체', ['영수증'])).toBeNull();
    expect(purchaseEvidenceOf('NONE', '카드', [])).toBe('NONE');
  });
});
