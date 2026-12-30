import {
  fromText,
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

  it('리틀리 문의 목록 칸 순서: 번호는 연락처가 아니고, 제목은 내용이 아니다', () => {
    const head = [
      '번호',
      '이름',
      '분류',
      '이메일',
      '휴대폰번호',
      '날짜/시간',
      '문의제목',
      '문의내용',
      '상태',
    ];
    const row = [
      '3',
      '테스트',
      '인테리어 상담',
      'a@b.c',
      '010-0000-1231',
      '26.12.30 11:26',
      '상담 요청',
      '32평 아파트, 예산 5000만원 정도요',
      '읽지 않음',
    ];
    const at = mapHeader(head);
    expect(head[at.phone!]).toBe('휴대폰번호');
    expect(head[at.message!]).toBe('문의내용');
    expect(head[at.time!]).toBe('날짜/시간');
    const x = rowToInquiry(head, row)!;
    expect(x).toMatchObject({
      phone: '010-0000-1231',
      day: '2026-12-30',
      areaPyeong: 32,
      budgetMan: 5000,
      message: '32평 아파트, 예산 5000만원 정도요',
    });
    expect(x.lines).toEqual(
      expect.arrayContaining(['문의제목: 상담 요청', '분류: 인테리어 상담']),
    );
    // 상태가 바뀌어도 같은 줄
    expect(rowToInquiry(head, [...row.slice(0, 8), '답변 완료'])!.ref).toBe(
      x.ref,
    );
  });

  it('보낸 사람 · 내용만 있는 문의 블록', () => {
    const head = ['휴대폰번호', '보낸 사람', '문의 제목', '문의 내용'];
    const at = mapHeader(head);
    expect(head[at.name!]).toBe('보낸 사람');
    expect(head[at.message!]).toBe('문의 내용');
    expect(fromText('1억 2천 생각하고 24평입니다')).toEqual({
      areaPyeong: 24,
      budgetMan: 12000,
    });
    expect(fromText('연락 주세요')).toEqual({
      areaPyeong: null,
      budgetMan: null,
    });
  });

  it('칸 맞추기로 고친 것이 먼저, 없음은 비운다', () => {
    const head = ['제출일시', '이름', '연락처', '메모', '하고 싶은 말'];
    expect(head[mapHeader(head).message!]).toBe('메모');
    const at = mapHeader(head, { message: '하고 싶은 말', address: '' });
    expect(head[at.message!]).toBe('하고 싶은 말');
    expect(at.address).toBeUndefined();
    expect(
      rowToInquiry(head, ['2026-12-30', '김', '010-1', '메모값', '말값'], {
        message: '하고 싶은 말',
      })!.ref,
    ).toBe(
      rowToInquiry(head, ['2026-12-30', '김', '010-1', '메모값', '말값'])!.ref,
    );
  });

  it('두 자리 연도와 잘못된 날짜', () => {
    expect(sheetDay('26.12.30 11:26')).toBe('2026-12-30');
    expect(sheetDay('2026년 1월 5일')).toBe('2026-01-05');
    expect(sheetDay('010-1234-5678')).toBeNull();
  });
});
