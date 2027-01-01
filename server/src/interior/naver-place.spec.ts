import { placeIdFrom } from './naver-place.service';
import { autoReplyEligible } from './sns-auto-reply';

describe('네이버 플레이스 주소 → 플레이스 아이디', () => {
  it('지도 · 플레이스 주소와 숫자만', () => {
    expect(placeIdFrom('https://map.naver.com/p/entry/place/1300815086')).toBe(
      '1300815086',
    );
    expect(placeIdFrom('https://m.place.naver.com/place/36648763/home')).toBe(
      '36648763',
    );
    expect(
      placeIdFrom(
        'https://map.naver.com/p/search/인테리어/place/1218493853?c=15.00',
      ),
    ).toBe('1218493853');
    expect(
      placeIdFrom('https://pcmap.place.naver.com/place/list?id=754596195'),
    ).toBe('754596195');
    expect(placeIdFrom('1672544093')).toBe('1672544093');
  });
  it('아이디가 없으면 null', () => {
    expect(placeIdFrom('https://naver.me/abc')).toBeNull();
    expect(placeIdFrom('엘케이빌더')).toBeNull();
  });
});

describe('네이버 리뷰 자동 답글 대상', () => {
  const since = '2027-01-01T05:00:00.000Z'; // 14시 KST 에 켬
  const s = { channels: { nv: since }, commentTarget: 'all' as const };
  const now = Date.parse('2027-01-01T06:20:00.000Z');
  it('켠 날 작성(날짜만) + 켠 뒤 가져온 리뷰는 대상', () => {
    const c = {
      channel: 'nv',
      body: '꼼꼼하게 시공해 주셔서 감사합니다',
      writtenAt: new Date('2027-01-01T00:00:00+09:00'),
      createdAt: new Date('2027-01-01T06:00:00.000Z'),
    };
    expect(autoReplyEligible(c, s, now)).toBe(true);
  });
  it('켜기 전에 가져온 리뷰 · 전날 리뷰는 빼요', () => {
    const base = { channel: 'nv', body: '좋아요' };
    expect(
      autoReplyEligible(
        {
          ...base,
          writtenAt: new Date('2027-01-01T00:00:00+09:00'),
          createdAt: new Date('2027-01-01T04:00:00.000Z'),
        },
        s,
        now,
      ),
    ).toBe(false);
    expect(
      autoReplyEligible(
        {
          ...base,
          writtenAt: new Date('2026-12-31T00:00:00+09:00'),
          createdAt: new Date('2027-01-01T06:00:00.000Z'),
        },
        s,
        now,
      ),
    ).toBe(false);
  });
});
