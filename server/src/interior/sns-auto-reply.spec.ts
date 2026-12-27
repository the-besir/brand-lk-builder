import { autoReplyAt, autoReplyDue, isQuestion } from './sns-auto-reply';

const w = new Date('2026-12-27T10:00:00Z');
const on = { autoReply: true, autoReplySince: '2026-12-27T09:00:00Z' };

describe('autoReplyAt', () => {
  it('댓글이 달린 뒤 50 ~ 60분 사이, 같은 댓글은 늘 같은 시각', () => {
    const offs = Array.from({ length: 200 }, (_, i) => {
      const at = autoReplyAt(`c-${i}`, w);
      expect(autoReplyAt(`c-${i}`, w)).toBe(at);
      return (at - w.getTime()) / 60_000;
    });
    expect(Math.min(...offs)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...offs)).toBeLessThanOrEqual(60);
    expect(offs.filter((m) => m < 55).length).toBeGreaterThan(60);
    expect(offs.filter((m) => m >= 55).length).toBeGreaterThan(60);
  });
});

describe('autoReplyDue', () => {
  const at = autoReplyAt('x', w);
  it('꺼져 있으면 안 단다 (기본값)', () => {
    expect(
      autoReplyDue('x', w, { autoReply: false, autoReplySince: null }, at),
    ).toBe(false);
  });
  it('정한 시각 전에는 안 단다', () => {
    expect(autoReplyDue('x', w, on, at - 1)).toBe(false);
    expect(autoReplyDue('x', w, on, at)).toBe(true);
  });
  it('3시간 넘게 늦으면 안 단다', () => {
    expect(autoReplyDue('x', w, on, at + 3 * 3600_000 + 1)).toBe(false);
  });
  it('켠 시각보다 먼저 달린 댓글은 안 단다', () => {
    expect(
      autoReplyDue(
        'x',
        w,
        { autoReply: true, autoReplySince: '2026-12-27T10:30:00Z' },
        at,
      ),
    ).toBe(false);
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
