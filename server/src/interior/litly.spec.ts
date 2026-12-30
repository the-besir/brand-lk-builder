import {
  mapHeader,
  parseSheetUrl,
  rowToInquiry,
  sheetArea,
  sheetBudget,
  sheetDay,
} from './litly.service';

describe('리틀리 시트', () => {
  it('시트 주소에서 문서 번호와 탭을 꺼낸다', () => {
    expect(
      parseSheetUrl(
        'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=123',
      ),
    ).toEqual({ sheetId: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', gid: 123 });
    expect(parseSheetUrl('https://litt.ly/abc')).toBeNull();
  });

  it('날짜 · 평수 · 예산을 읽는다', () => {
    expect(sheetDay('2026. 12. 30 오후 2:22:11')).toBe('2026-12-30');
    expect(sheetDay('2026-01-05 09:00')).toBe('2026-01-05');
    expect(sheetArea('32평')).toBe(32);
    expect(sheetArea('84㎡')).toBe(25);
    expect(sheetBudget('5,000만원')).toBe(5000);
    expect(sheetBudget('1억 2천')).toBe(12000);
    expect(sheetBudget('50000000')).toBe(5000);
    expect(sheetBudget('')).toBeNull();
  });

  it('머리줄로 칸을 찾고, 남는 칸은 메모 줄로', () => {
    const head = [
      '제출일시',
      '성함',
      '연락처',
      '아파트명',
      '평수',
      '예산',
      '공사 희망 시기',
      '문의 내용',
      '유입 경로',
    ];
    const row = [
      '2026-12-30 14:00',
      '홍길동',
      '010-1234-5678',
      '래미안 101동',
      '32평',
      '5000만원',
      '3월',
      '전체 리모델링 문의',
      '인스타',
    ];
    expect(Object.keys(mapHeader(head)).sort()).toEqual(
      [
        'address',
        'area',
        'budget',
        'message',
        'name',
        'phone',
        'time',
        'timing',
      ].sort(),
    );
    const x = rowToInquiry(head, row)!;
    expect(x).toMatchObject({
      day: '2026-12-30',
      name: '홍길동',
      phone: '010-1234-5678',
      address: '래미안 101동',
      areaPyeong: 32,
      budgetMan: 5000,
      timing: '3월',
      message: '전체 리모델링 문의',
    });
    expect(x.lines).toContain('유입 경로: 인스타');
    // 같은 줄은 늘 같은 번호, 뒤에 칸이 더 붙어도 그대로
    expect(rowToInquiry(head, [...row, '처리함'])!.ref).toBe(x.ref);
    expect(rowToInquiry(head, ['', '', ''])).toBeNull();
  });
});
