import {
  knownPlace,
  placeOf,
  readUltra,
  toGrid,
  ultraBase,
} from './weather-lib';
import { regionOf } from '../work/home/home.logic';

const grid = (a: string) => {
  const p = placeOf(a, regionOf(a));
  return toGrid(p.lat, p.lon);
};

describe('주소 → 기상청 격자', () => {
  it.each([
    ['서울특별시 중구 세종대로 110', 60, 127],
    ['부산광역시 연제구 중앙대로 1001', 98, 76],
    ['전북특별자치도 전주시 완산구', 63, 89],
    ['제주특별자치도 제주시 문연로 6', 53, 38],
  ])('%s → (%i, %i)', (a, nx, ny) => expect(grid(a)).toEqual({ nx, ny }));

  it('이름이 겹치는 곳은 도로 가른다', () => {
    expect(grid('경기도 광주시 송정동')).not.toEqual(grid('광주광역시 서구'));
    expect(grid('경남 고성군 고성읍')).not.toEqual(
      grid('강원특별자치도 고성군 간성읍'),
    );
  });

  it('시 · 군을 못 찾으면 도청 쪽, 그것도 없으면 서울', () => {
    expect(grid('전북 어딘가')).toEqual(grid('전북 전주시'));
    expect(grid('래미안 101동')).toEqual(grid('서울'));
  });

  it('knownPlace: 지역이 들어 있는 주소인지', () => {
    expect(knownPlace('전북 완주군 봉동읍')).toBe(true);
    expect(knownPlace('완주군 삼례읍')).toBe(true);
    expect(knownPlace('인천광역시 연수구')).toBe(true);
    expect(knownPlace('래미안 101동 1203호')).toBe(false);
    expect(knownPlace('')).toBe(false);
  });
});

describe('ultraBase: 초단기예보 발표 시각(한국 시간)', () => {
  it('45분 지나면 이번 시 30분, 전이면 한 시간 앞', () => {
    expect(ultraBase(new Date('2026-12-29T01:50:00Z'))).toEqual({
      date: '20261229',
      time: '1030',
    });
    expect(ultraBase(new Date('2026-12-29T01:10:00Z'))).toEqual({
      date: '20261229',
      time: '0930',
    });
  });
  it('자정 넘어 45분 전이면 전날 23시 30분', () => {
    expect(ultraBase(new Date('2026-12-28T15:20:00Z'))).toEqual({
      date: '20261228',
      time: '2330',
    });
  });
});

describe('readUltra', () => {
  const it3 = (t: string, c: string, v: string) => ({
    category: c,
    fcstDate: '20261229',
    fcstTime: t,
    fcstValue: v,
  });
  it('가장 가까운 시각의 기온 · 하늘', () => {
    expect(
      readUltra([
        it3('1100', 'T1H', '5'),
        it3('1000', 'T1H', '-2.4'),
        it3('1000', 'SKY', '3'),
        it3('1000', 'PTY', '0'),
      ]),
    ).toEqual({ temp: -2, sky: '구름많음', log: '흐림' });
  });
  it('비 · 눈이 하늘보다 먼저', () => {
    expect(
      readUltra([
        it3('1000', 'T1H', '1'),
        it3('1000', 'SKY', '4'),
        it3('1000', 'PTY', '3'),
      ]),
    ).toEqual({
      temp: 1,
      sky: '눈',
      log: '눈',
    });
    expect(
      readUltra([
        it3('1000', 'T1H', '8'),
        it3('1000', 'SKY', '1'),
        it3('1000', 'PTY', '5'),
      ])?.log,
    ).toBe('비');
  });
  it('기온이 없으면 null', () => {
    expect(readUltra([])).toBeNull();
    expect(readUltra([it3('1000', 'SKY', '1')])).toBeNull();
  });
});
