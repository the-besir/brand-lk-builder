import { placeIdOf } from './collector.service';

describe('플레이스 번호 읽기', () => {
  it('번호 · 지도 주소 · 모바일 주소에서 번호만', () => {
    expect(placeIdOf('1234567890')).toBe('1234567890');
    expect(
      placeIdOf('https://map.naver.com/p/entry/place/1234567890?c=15.00'),
    ).toBe('1234567890');
    expect(
      placeIdOf('https://m.place.naver.com/restaurant/36648763/home'),
    ).toBe('36648763');
    expect(placeIdOf('https://m.place.naver.com/place/36648763')).toBe(
      '36648763',
    );
    expect(placeIdOf('')).toBeNull();
    expect(placeIdOf('엘케이빌더')).toBeUndefined();
  });
});
