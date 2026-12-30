import {
  autoReplyAt,
  autoReplyDue,
  isPositive,
  isQuestion,
  replySettingsOf,
} from './sns-auto-reply';

const w = new Date('2026-12-27T10:00:00Z');
const got = new Date('2026-12-27T10:03:00Z'); // 가져온 시각
const min = 60_000;
const c = (o: Partial<{ channel: string; body: string }> = {}) => ({
  channel: 'ig',
  body: '너무 예쁘네요',
  writtenAt: w,
  createdAt: got,
  ...o,
});
const on = {
  channels: { ig: '2026-12-27T09:00:00Z' },
  commentTarget: 'all' as const,
};

describe('autoReplyAt', () => {
  it('가져오고 10분 뒤 이후 첫 10분 칸', () => {
    expect(new Date(autoReplyAt(got)).toISOString()).toBe(
      '2026-12-27T10:20:00.000Z',
    );
  });
});

describe('autoReplyDue', () => {
  it('꺼져 있으면 안 단다 (기본값)', () => {
    expect(
      autoReplyDue(c(), replySettingsOf(null), got.getTime() + 20 * min),
    ).toBe(false);
  });
  it('가져오고 10분 전에는 안 단다', () => {
    expect(autoReplyDue(c(), on, got.getTime() + 9 * min)).toBe(false);
    expect(autoReplyDue(c(), on, got.getTime() + 10 * min)).toBe(true);
  });
  it('3시간 넘게 늦으면 안 단다', () => {
    expect(
      autoReplyDue(c(), on, got.getTime() + 10 * min + 3 * 3600_000 + 1),
    ).toBe(false);
  });
  it('켜지 않은 채널 · 켠 시각보다 먼저 달린 댓글은 안 단다', () => {
    expect(
      autoReplyDue(c({ channel: 'th' }), on, got.getTime() + 10 * min),
    ).toBe(false);
    expect(
      autoReplyDue(
        c(),
        { channels: { ig: '2026-12-27T10:30:00Z' } },
        got.getTime() + 10 * min,
      ),
    ).toBe(false);
  });
  it('좋은 댓글만이면 칭찬 댓글에만', () => {
    const pos = { ...on, commentTarget: 'pos' as const };
    expect(autoReplyDue(c(), pos, got.getTime() + 10 * min)).toBe(true);
    expect(
      autoReplyDue(c({ body: '잘 봤습니다' }), pos, got.getTime() + 10 * min),
    ).toBe(false);
    expect(
      autoReplyDue(c({ body: '잘 봤습니다' }), on, got.getTime() + 10 * min),
    ).toBe(true);
  });
});

describe('replySettingsOf', () => {
  it('예전 전체 스위치가 켜져 있었으면 인스타 · 스레드 둘 다', () => {
    const s = replySettingsOf({
      autoReply: true,
      autoReplySince: '2026-12-01T00:00:00.000Z',
    });
    expect(s.channels).toEqual({
      ig: '2026-12-01T00:00:00.000Z',
      th: '2026-12-01T00:00:00.000Z',
    });
    expect(s.commentTarget).toBe('all');
  });
  it('채널 값이 있으면 그것이 우선', () => {
    const s = replySettingsOf({
      autoReply: true,
      channels: { th: '2026-12-30T00:00:00.000Z' },
    });
    expect(s.channels).toEqual({ th: '2026-12-30T00:00:00.000Z' });
    expect(s.autoReply).toBe(true);
  });
});

describe('isPositive', () => {
  it('칭찬은 좋은 댓글, 불만이 섞이면 아니다', () => {
    expect(isPositive('거실 너무 예쁘네요 👍')).toBe(true);
    expect(isPositive('예쁜데 누수가 있어서 실망')).toBe(false);
    expect(isPositive('시공 기간 얼마나')).toBe(false);
  });
});

describe('isQuestion', () => {
  it('질문', () => {
    for (const s of [
      '주차 되나요',
      '몇시까지 해요?',
      '가격 얼마예요',
      '포장 가능한가요ㅎㅎ',
      '여기 어디에요',
      '언제 오픈해요~',
      '혹시 단체석 있나',
      '맛있겠죠',
      '배달도 되나여',
    ])
      expect([s, isQuestion(s)]).toEqual([s, true]);
  });
  it('질문이 아닌 댓글', () => {
    for (const s of [
      '너무 맛있어요!',
      '또 갈게요',
      '최고 👍',
      '사장님 친절하세요ㅎㅎ',
      '쭈꾸미 존맛',
      '다음에 가족이랑 올게요',
    ])
      expect([s, isQuestion(s)]).toEqual([s, false]);
  });
});
