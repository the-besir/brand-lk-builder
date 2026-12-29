import {
  contractDiff,
  contractHash,
  parseTerms,
  type ContractSnapshot,
} from './contract.service';

const base = {
  projectName: '현장',
  address: '완주',
  areaPyeong: 34,
  startDate: '2026-12-28',
  endDate: '2027-01-30',
  contractDate: '2026-12-21',
  amount: 11_330_000,
  amountKo: '일천일백삼십삼만',
  supply: 10_300_000,
  vat: 1_030_000,
  estimate: null,
  customer: '손님',
  milestones: [
    {
      label: '계약금',
      ratio: 10,
      amount: 1_133_000,
      dueDate: '2026-12-21',
      memo: null,
    },
  ],
  company: { name: '회사', ceo: '', bizNo: '', address: '', phone: '' },
  account: '',
  terms: [{ title: '공사 범위', body: '견적서대로' }],
} satisfies ContractSnapshot;

describe('contractHash', () => {
  it('키 순서가 달라도 같은 지문', () => {
    const shuffled = Object.fromEntries(
      Object.entries(base).reverse(),
    ) as unknown as ContractSnapshot;
    expect(contractHash(shuffled)).toBe(contractHash(base));
    expect(contractHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });
  it('내용이 바뀌면 다른 지문', () => {
    expect(contractHash({ ...base, amount: 11_330_001 })).not.toBe(
      contractHash(base),
    );
    expect(
      contractHash({
        ...base,
        terms: [{ title: '공사 범위', body: '견적서대로.' }],
      }),
    ).not.toBe(contractHash(base));
  });
});

describe('contractDiff: 굳힌 계약서와 달라진 묶음', () => {
  it('같으면 빈 목록', () => {
    expect(contractDiff(base, base)).toEqual([]);
  });
  it('바뀐 묶음만 이름으로', () => {
    expect(
      contractDiff(base, {
        ...base,
        amount: 12_000_000,
        endDate: '2027-02-10',
        terms: [...base.terms, { title: '하자 보수', body: '2년' }],
      }),
    ).toEqual(['금액', '공사 기간', '계약 조항']);
  });
  it('예전 계약서에 없던 칸은 바뀐 것으로', () => {
    const old: Partial<ContractSnapshot> = { ...base };
    delete old.account;
    expect(contractDiff(old, base)).toEqual(['회사 정보 · 계좌']);
  });
});

describe('parseTerms', () => {
  it("'제목: 내용' 은 조 제목으로, 나머지는 본문만", () => {
    expect(
      parseTerms(
        '공사 범위: 견적서대로\n\n  그냥 문장  \n시각 10:30 에 시작한다는 아주 긴 문장의 앞부분이 스무 글자를 넘어요: 끝',
      ),
    ).toEqual([
      { title: '공사 범위', body: '견적서대로' },
      { title: '', body: '그냥 문장' },
      {
        title: '',
        body: '시각 10:30 에 시작한다는 아주 긴 문장의 앞부분이 스무 글자를 넘어요: 끝',
      },
    ]);
  });
});
