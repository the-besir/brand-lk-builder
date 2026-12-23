import {
  freshItems,
  inspectionDue,
  inspectionSummary,
  mergeItems,
  templateFor,
  type InspectionItem,
} from './inspection.service';

describe('품질 점검', () => {
  const today = '2026-12-23';

  it('공종 기본 항목 · 점검할 때', () => {
    expect(templateFor('욕실')).toContain('방수 담수 시험 48시간');
    expect(templateFor('기타·관리')).toEqual([]);
    expect(freshItems('설비').map((i) => i.key)).toEqual([
      't0',
      't1',
      't2',
      't3',
    ]);
    expect(
      inspectionDue(
        { trade: '욕실', done: false, endDate: '2026-12-23' },
        today,
      ),
    ).toBe(true);
    expect(
      inspectionDue(
        { trade: '욕실', done: false, endDate: '2026-12-24' },
        today,
      ),
    ).toBe(false);
    expect(
      inspectionDue(
        { trade: '욕실', done: true, endDate: '2026-12-30' },
        today,
      ),
    ).toBe(true);
    expect(
      inspectionDue(
        { trade: '기타·관리', done: true, endDate: '2026-12-01' },
        today,
      ),
    ).toBe(false);
  });

  it('항목 합치기: 키 이어 가기 · 새 키 · 넘긴 손볼 곳 유지', () => {
    const prev: InspectionItem[] = [
      {
        key: 't0',
        label: 'A',
        result: 'fix',
        note: null,
        punchId: 'p1',
        punchNo: 3,
      },
      {
        key: 't1',
        label: 'B',
        result: null,
        note: null,
        punchId: null,
        punchNo: null,
      },
    ];
    const out = mergeItems(
      prev,
      [
        { key: 't0', label: 'A', result: 'fix', note: ' 실리콘 ' },
        { label: '새 항목', result: 'ok' },
        { key: 'zz', label: '모르는 키', result: 'na' },
        { key: 't0', label: '같은 키 두 번', result: 'ok' },
      ],
      false,
    );
    expect(out.map((i) => i.key)).toEqual(['t0', 'n0', 'n1', 'n2']);
    expect(out[0]).toMatchObject({ punchId: 'p1', punchNo: 3, note: '실리콘' });
    expect(out[3].punchId).toBeNull();
    // t1 은 빠졌다
    expect(out.some((i) => i.key === 't1')).toBe(false);
  });

  it('끝낼 때는 결과를 다 골라야 하고, 빈 항목 · 빈 이름은 안 된다', () => {
    expect(() =>
      mergeItems([], [{ label: 'A', result: 'ok' }, { label: 'B' }], true),
    ).toThrow('1개');
    expect(() => mergeItems([], [], false)).toThrow();
    expect(() => mergeItems([], [{ label: '  ' }], false)).toThrow();
    expect(mergeItems([], [{ label: 'B' }], false)[0].result).toBeNull();
  });

  it('요약: 점검할 공종 · 끝낸 것 · 안 끝낸 것', () => {
    const s = inspectionSummary(
      [
        {
          trade: '욕실',
          done: true,
          endDate: '2026-12-20',
          name: '욕실',
          status: 'DONE',
        },
        {
          trade: '타일',
          done: false,
          endDate: '2026-12-22',
          name: '타일',
          status: 'DRAFT',
        },
        {
          trade: '도배',
          done: false,
          endDate: '2026-12-28',
          name: '도배',
          status: null,
        },
        {
          trade: '기타·관리',
          done: true,
          endDate: '2026-12-01',
          name: '청소',
          status: null,
        },
      ],
      today,
    );
    expect(s).toEqual({ needed: 3, done: 1, pending: ['타일'] });
  });
});
