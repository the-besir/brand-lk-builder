import { ServiceUnavailableException } from '@nestjs/common';
import { ConsultAskService } from './consult-ask.service';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
const u = { id: 'u1', kind: 'ADMIN' } as never;

function make(reads: unknown[], existing: string[] = []) {
  const ai = { readImage: jest.fn() };
  for (const r of reads)
    if (r instanceof Error) ai.readImage.mockRejectedValueOnce(r);
    else ai.readImage.mockResolvedValueOnce(r);
  const prisma = {
    consultAsk: {
      findMany: jest
        .fn()
        .mockResolvedValue(existing.map((question) => ({ question }))),
    },
  };
  const files = {
    read: jest.fn().mockResolvedValue({ body: PNG, mime: 'image/png' }),
  };
  const lib = {
    project: jest.fn().mockResolvedValue({ id: 'p1' }),
    ownFiles: jest.fn().mockResolvedValue([]),
  };
  const svc = new ConsultAskService(
    prisma as never,
    {} as never,
    files as never,
    ai as never,
    lib as never,
  );
  return { svc, ai };
}

const ask = (question: string, answered = false) => ({
  who: '최민우',
  question,
  quote: `${question} 되나요?`,
  askedOn: '2026-12-20',
  answered,
  reply: answered ? '가능하다고 답함' : null,
});

describe('ConsultAskService.read', () => {
  it('캡처 여러 장에서 뽑은 요청을 합치고, 겹치는 질문 · 이미 있는 요청을 표시한다', async () => {
    const { svc } = make(
      [
        {
          lines: [
            {
              who: '최민우',
              company: false,
              text: '욕실 타일 바꿀 수 있나요?',
              date: null,
            },
          ],
          asks: [ask('욕실 타일 색 변경'), ask('주방 콘센트 추가', true)],
        },
        { lines: [], asks: [ask('욕실 타일  색 변경'), ask('입주 청소 일정')] },
      ],
      ['입주 청소 일정'],
    );
    const r = await svc.read(u, 'p1', ['f1', 'f2']);
    expect(r.items.map((x) => x.question)).toEqual([
      '욕실 타일 색 변경',
      '주방 콘센트 추가',
      '입주 청소 일정',
    ]);
    expect(r.items[1].status).toBe('DONE');
    expect(r.items[0].status).toBe('NEW');
    expect(r.items[2].dup).toBe(true);
    expect(r.items[0].shot).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.failed).toEqual([]);
  });

  it('한 장을 못 읽으면 그 번호만 알려 주고 나머지는 돌려준다', async () => {
    const { svc } = make([
      new Error('bad'),
      { lines: [], asks: [ask('도배 색')] },
    ]);
    const r = await svc.read(u, 'p1', ['f1', 'f2']);
    expect(r.failed).toEqual([1]);
    expect(r.items).toHaveLength(1);
  });

  it('AI 연결이 안 되면 사람이 읽을 문구로 실패', async () => {
    const { svc } = make([new ServiceUnavailableException('x')]);
    await expect(svc.read(u, 'p1', ['f1'])).rejects.toThrow(
      'AI 가 캡처를 읽지 못했어요',
    );
  });

  it('날짜 모양이 아니면 비운다', async () => {
    const { svc } = make([
      { lines: [], asks: [{ ...ask('창호'), askedOn: '12월 20일' }] },
    ]);
    const r = await svc.read(u, 'p1', ['f1']);
    expect(r.items[0].askedOn).toBeNull();
  });
});
