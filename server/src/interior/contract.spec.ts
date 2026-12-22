import {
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
