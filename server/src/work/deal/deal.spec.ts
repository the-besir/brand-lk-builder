import { categoryOfTrade, mergeGroups } from './deal-finish.service';
import {
  coreDiff,
  finishOrderIndex,
  readLines,
  roundStatus,
  roundTitle,
  sameCore,
} from './deal-lines';
import { applyProjectTerms } from './deal-misc.service';
import { splitAmount } from './deal-money.service';
import { quoteTotal, withExtra } from './deal-quote.service';
import { showAllows } from './deal-share.view';

describe('splitAmount', () => {
  it('부가세를 안 정했으면 합계 ÷ 1.1 로 나눈다', () => {
    expect(splitAmount(35_280_000)).toEqual({
      total: 35_280_000,
      supply: 32_072_727,
      vat: 3_207_273,
      custom: false,
    });
  });
  it('부가세 없는 계약은 공급가 = 합계', () => {
    expect(splitAmount(1_000_000, null)).toMatchObject({
      supply: 1_000_000,
      vat: null,
    });
  });
  it('직접 정한 부가세', () => {
    expect(splitAmount(1_100_000, 90_000)).toMatchObject({
      supply: 1_010_000,
      vat: 90_000,
      custom: true,
    });
  });
});

describe('발주 줄', () => {
  it('줄이 없는 예전 지출은 품목 한 줄로 본다', () => {
    const ls = readLines({
      id: 'e1',
      item: '실크 도배',
      status: 'REQUESTED',
      lines: null,
    });
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ ref: 'item:e1', state: 'WAIT', qty: 1 });
  });
  it('예전 OrderLine 은 상태를 지출 상태로 채운다', () => {
    const ls = readLines({
      id: 'e2',
      item: 'x',
      status: 'ORDERED',
      lines: [
        {
          ref: 'est:1',
          name: '천장',
          spec: null,
          unit: '식',
          qty: 2,
          cost: 1000,
        },
      ],
    });
    expect(ls[0]).toMatchObject({ state: 'DONE', cost: 1000, brand: '' });
  });
  it('다 발주완료면 ORDERED, 대기가 있으면 REQUESTED, 입고 뒤에는 그대로', () => {
    expect(roundStatus('REQUESTED', [{ state: 'DONE' }])).toBe('ORDERED');
    expect(roundStatus('ORDERED', [{ state: 'WAIT' }])).toBe('REQUESTED');
    expect(roundStatus('PAID', [{ state: 'WAIT' }])).toBe('PAID');
  });
  it('차수 이름에 말줄임표를 쓰지 않는다', () => {
    const t = roundTitle('목공', [{ name: 'a'.repeat(200) }, { name: 'b' }]);
    expect(t.length).toBeLessThanOrEqual(100);
    expect(t).not.toMatch(/…|\.\.\./);
    expect(roundTitle('목공', [{ name: '천장' }, { name: '몰딩' }])).toBe(
      '목공 발주 · 천장 외 1건',
    );
  });
  it('원본과 바뀐 칸만 알려 준다', () => {
    const a = { name: '강마루', brand: '', spec: '', unit: '평', qty: 30 };
    const b = { ...a, qty: 34 };
    expect(sameCore(a, b)).toBe(false);
    expect(coreDiff(a, b)).toEqual({ qty: 34 });
  });
});

describe('마감재 그룹', () => {
  it('저장한 그룹 뒤에 줄에만 있는 공간을 붙이고 겹치지 않는다', () => {
    expect(
      mergeGroups(
        [
          { name: '거실', kind: 'MAT' },
          { name: '가전', kind: 'APPL' },
        ],
        ['욕실', '거실'],
      ),
    ).toEqual([
      { name: '거실', kind: 'MAT' },
      { name: '가전', kind: 'APPL' },
      { name: '욕실', kind: 'MAT' },
    ]);
  });
  it('견적 공정에서 마감재 분류를 고른다', () => {
    expect(categoryOfTrade('도배')).toBe('벽 · 도배');
    expect(categoryOfTrade('철거')).toBe('기타');
  });
});

describe('견적 합계 · 덧붙는 값', () => {
  it('부가세를 더한 합계', () => {
    expect(
      quoteTotal({
        discountPct: 0,
        externalRef: null,
        items: [{ qty: 1, price: 1_000_000 }],
      }).total,
    ).toBe(1_100_000);
  });
  it('extra 의 다른 값은 두고 바꾼 값만, undefined 는 지운다', () => {
    const r = withExtra(
      { suplexId: 'x', extra: { label: '1차', replaced: true } },
      { replaced: undefined },
    );
    expect(r).toEqual({ suplexId: 'x', extra: { label: '1차' } });
  });
});

describe('계약 조항', () => {
  const co = [{ title: '제1조', body: '회사 조항' }];
  it('현장 조항이 없으면 회사 조항, 붙임은 맨 뒤', () => {
    expect(applyProjectTerms(co, { terms: null, attach: ['공정표'] })).toEqual([
      ...co,
      { title: '붙임', body: '공정표' },
    ]);
  });
  it('현장 조항이 있으면 그것', () => {
    const own = [{ title: '특약', body: '현장 조항' }];
    expect(applyProjectTerms(co, { terms: own, attach: [] })).toEqual(own);
  });
});

describe('시안 칸 보이기', () => {
  it('사진만 · 파일만 · 모두', () => {
    expect(showAllows('photo', 'image/png')).toBe(true);
    expect(showAllows('photo', 'application/pdf')).toBe(false);
    expect(showAllows('file', 'application/pdf')).toBe(true);
    expect(showAllows('off', 'image/png')).toBe(false);
  });
});

describe('finishOrderIndex', () => {
  it('마감재 줄이 들어간 발주 자리를 찾고, 뒤 차수가 앞 차수를 덮는다', () => {
    const line = (finishId: string, state: 'WAIT' | 'DONE') => ({
      ref: `finish:${finishId}`,
      name: '타일',
      finishId,
      state,
    });
    const idx = finishOrderIndex([
      { id: 'e1', item: '', status: 'REQUESTED', lines: [line('f1', 'WAIT')] },
      {
        id: 'e2',
        item: '',
        status: 'ORDERED',
        lines: [line('f1', 'DONE'), line('f2', 'WAIT')],
      },
      { id: 'e3', item: '예전 지출', status: 'PAID', lines: null },
    ]);
    expect(idx.get('f1')).toEqual({
      expenseId: 'e2',
      status: 'ORDERED',
      state: 'DONE',
    });
    expect(idx.get('f2')?.state).toBe('WAIT');
    expect(idx.size).toBe(2);
  });
});
