import { sniffImage } from './home-asset.service';
import {
  exampleTemp,
  patchMaterials,
  pickNotice,
  regionOf,
  uniqueGroups,
} from './home.logic';

const n = (
  id: string,
  at: string,
  o: Partial<{ active: boolean; startsOn: string; endsOn: string }> = {},
) => ({
  id,
  active: o.active ?? true,
  startsOn: o.startsOn ?? null,
  endsOn: o.endsOn ?? null,
  createdAt: new Date(at),
});

describe('pickNotice', () => {
  const rows = [
    n('old', '2026-12-01T00:00:00Z'),
    n('new', '2026-12-20T00:00:00Z'),
    n('off', '2026-12-25T00:00:00Z', { active: false }),
    n('later', '2026-12-26T00:00:00Z', { startsOn: '2027-01-02' }),
    n('ended', '2026-12-26T00:00:00Z', { endsOn: '2026-12-24' }),
  ];
  it('기간 안에서 켜진 가장 최근 공지', () => {
    expect(pickNotice(rows, new Set(), '2026-12-27')?.id).toBe('new');
  });
  it('닫은 공지는 건너뛴다', () => {
    expect(pickNotice(rows, new Set(['new']), '2026-12-27')?.id).toBe('old');
    expect(pickNotice(rows, new Set(['new', 'old']), '2026-12-27')).toBeNull();
  });
  it('시작일이 된 공지가 나온다', () => {
    expect(pickNotice(rows, new Set(), '2027-01-02')?.id).toBe('later');
  });
});

describe('regionOf', () => {
  it.each([
    ['전북특별자치도 완주군 봉동읍 1', '완주'],
    ['경기 성남시 분당구 정자동', '성남'],
    ['서울특별시 강남구 테헤란로', '서울'],
    ['부산 해운대구', '부산'],
    ['', '서울'],
  ])('%s → %s', (a, r) => expect(regionOf(a)).toBe(r));
});

it('exampleTemp: 달마다 평균 기온', () => {
  expect(exampleTemp('2026-12-27')).toBe(0);
  expect(exampleTemp('2026-08-01')).toBe(26);
});

describe('patchMaterials', () => {
  it('공정을 붙이고 빈 값은 지운다', () => {
    const a = patchMaterials({}, ['x', 'y'], { trade: '목공' });
    expect(a).toEqual({ x: { trade: '목공' }, y: { trade: '목공' } });
    const b = patchMaterials(a, ['x'], { hidden: true });
    expect(b.x).toEqual({ trade: '목공', hidden: true });
    const c = patchMaterials(b, ['x', 'y'], { trade: '' });
    expect(c).toEqual({ x: { hidden: true } });
    expect(patchMaterials(c, ['x'], { hidden: false })).toEqual({});
  });
});

it('uniqueGroups: 같은 이름은 앞의 것만', () => {
  expect(
    uniqueGroups([
      { name: 'A', states: ['IN_PROGRESS', 'IN_PROGRESS'] },
      { name: ' A ', states: ['COMPLETED'] },
      { name: 'B', states: [] },
    ]),
  ).toEqual({ A: ['IN_PROGRESS'], B: [] });
});

it('sniffImage', () => {
  expect(
    sniffImage(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
    ),
  ).toBe('image/png');
  expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  expect(sniffImage(Buffer.from('RIFF0000WEBPVP8 ', 'latin1'))).toBe(
    'image/webp',
  );
  expect(sniffImage(Buffer.from('<svg></svg>'))).toBeNull();
});
