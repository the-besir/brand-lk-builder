import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { cleanWarehouseItems } from '../work/home/home-warehouse-read.service';
import { cleanReceipt } from '../work/spend/spend-receipt.service';
import { docMime, docReadError, sniffDoc } from './doc-input';

describe('문서 읽기 입력', () => {
  it('앞 바이트로 형식을 본다', () => {
    expect(sniffDoc(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))).toBe(
      'image/jpeg',
    );
    expect(sniffDoc(Buffer.from('%PDF-1.7\n...'))).toBe('application/pdf');
    expect(sniffDoc(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffDoc(Buffer.from('....ftypheic....'))).toBeNull();
  });

  it('빈 파일 · 모르는 형식은 거절', () => {
    expect(() => docMime(Buffer.alloc(0))).toThrow(BadRequestException);
    expect(() => docMime(Buffer.from('....ftypheic....'))).toThrow(/HEIC/);
  });

  it('AI 실패 문구', () => {
    expect(
      docReadError(new ServiceUnavailableException('x'), '영수증').message,
    ).toBe('AI 연결이 아직 안 돼 있어요. 직접 적어 주세요.');
    expect(docReadError(new Error('boom'), '영수증').message).toBe(
      '영수증을 읽지 못했어요. 직접 적어 주세요.',
    );
  });
});

describe('영수증 읽은 값 정리', () => {
  const trades = ['타일', '도배'];
  it('정한 값만 남기고 모르는 값은 기본값', () => {
    const r = cleanReceipt(
      {
        date: '2026-13-40',
        amount: 55000.4,
        payee: ' 대성자재 ',
        account: '',
        kind: '식비',
        trade: '없는공정',
        item: '실리콘 외 1건',
        vatType: '별도',
        method: '카드',
        lines: [
          { name: '실리콘', spec: '백색', qty: 10, unit: '개', cost: 4000 },
          { name: '', spec: '', qty: 1, unit: '', cost: 0 },
          { name: '테이프', spec: '', qty: -1, unit: '', cost: 3000 },
        ],
      },
      'a.jpg',
      trades,
      '2026-12-28',
    );
    expect(r).toMatchObject({
      example: false,
      source: 'a.jpg',
      date: '2026-12-28',
      amount: 55000,
      payee: '대성자재',
      kind: '자재',
      trade: '',
      vatType: '포함',
      method: '카드',
    });
    expect(r.lines).toEqual([
      { name: '실리콘', spec: '백색', qty: 10, unit: '개', cost: 4000 },
      { name: '테이프', spec: null, qty: 1, unit: '개', cost: 3000 },
    ]);
  });

  it('앞날 날짜는 오늘로, 맞는 공정은 남긴다', () => {
    const r = cleanReceipt(
      { date: '2027-01-05', trade: '타일', kind: '경비', vatType: '없음' },
      '',
      trades,
      '2026-12-28',
    );
    expect(r).toMatchObject({
      date: '2026-12-28',
      trade: '타일',
      kind: '경비',
      vatType: '없음',
      amount: 0,
      lines: [],
    });
  });
});

describe('창고 품목 읽은 값 정리', () => {
  it('이름 없는 줄은 빼고 수량 · 단위 기본값', () => {
    expect(
      cleanWarehouseItems({
        items: [
          {
            name: '석고보드',
            brand: 'KCC',
            spec: '9.5T',
            unit: '장',
            qty: 40,
            note: '',
          },
          { name: ' ', brand: '', spec: '', unit: '', qty: 1, note: '' },
          { name: '각재', brand: '', spec: '', unit: '', qty: 0, note: '' },
        ],
      }),
    ).toEqual([
      {
        name: '석고보드',
        brand: 'KCC',
        spec: '9.5T',
        unit: '장',
        qty: 40,
        note: '',
      },
      { name: '각재', brand: '', spec: '', unit: '개', qty: 1, note: '' },
    ]);
    expect(cleanWarehouseItems(null)).toEqual([]);
  });
});
