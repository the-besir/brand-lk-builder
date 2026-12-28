import { LandPrefetchService, leadLandQuery } from './land-prefetch.service';

const AT10 = new Date('2026-12-28T01:00:00Z'); // 한국 10시
const AT23 = new Date('2026-12-28T14:00:00Z'); // 한국 23시

function make(o: {
  pending?: number;
  leads?: { siteName: string | null; address: string }[];
  cache?: Record<string, unknown>;
  jobs?: string[];
}) {
  const cache = o.cache ?? {};
  const prisma = {
    job: {
      count: jest.fn().mockResolvedValue(o.pending ?? 0),
      findUnique: jest.fn(({ where }: { where: { dedupeKey: string } }) =>
        Promise.resolve(
          (o.jobs ?? []).some((k) => where.dedupeKey.startsWith(k))
            ? { id: 'x' }
            : null,
        ),
      ),
    },
    lead: { findMany: jest.fn().mockResolvedValue(o.leads ?? []) },
    setting: {
      findUnique: jest.fn(({ where }: { where: { key: string } }) =>
        Promise.resolve(
          cache[where.key]
            ? { value: { at: Date.now(), view: cache[where.key] } }
            : null,
        ),
      ),
    },
  };
  const jobs = {
    enqueue: jest.fn((kind: string, params: unknown) =>
      Promise.resolve({ id: 'j', kind, params }),
    ),
  };
  return { s: new LandPrefetchService(prisma as never, jobs as never), jobs };
}

const view = (complexes: unknown[], pyeongs: unknown[] = []) => ({
  status: 'DONE',
  error: null,
  complex: null,
  complexes,
  pyeongs,
});

describe('네이버 부동산 미리 찾기', () => {
  const env = process.env.COLLECTOR_TOKEN;
  beforeAll(() => (process.env.COLLECTOR_TOKEN = 't'));
  afterAll(() => (process.env.COLLECTOR_TOKEN = env));

  it('문의 창과 같은 검색어', () => {
    expect(leadLandQuery({ siteName: ' 래미안 ', address: '서울' })).toBe(
      '래미안',
    );
    expect(leadLandQuery({ siteName: null, address: '삼례 이지움' })).toBe(
      '삼례 이지움',
    );
  });

  it('기억이 없는 최근 문의를 낮은 우선순위로 하나 맡긴다', async () => {
    const { s, jobs } = make({
      leads: [
        { siteName: '래미안', address: '' },
        { siteName: '자이', address: '' },
      ],
    });
    await s.tick(AT10);
    expect(jobs.enqueue).toHaveBeenCalledTimes(1);
    expect(jobs.enqueue).toHaveBeenCalledWith(
      'naver.land-plan',
      { query: '래미안', prefetch: true },
      expect.objectContaining({ priority: 5, maxAttempts: 1 }),
    );
  });

  it('밤 · 맡긴 것이 남아 있으면 맡기지 않는다', async () => {
    const night = make({ leads: [{ siteName: '래미안', address: '' }] });
    expect(await night.s.tick(AT23)).toBeNull();
    const busy = make({
      pending: 1,
      leads: [{ siteName: '래미안', address: '' }],
    });
    expect(await busy.s.tick(AT10)).toBeNull();
    expect(busy.jobs.enqueue).not.toHaveBeenCalled();
  });

  it('이미 맡겼던 검색은 건너뛰고 다음 문의로', async () => {
    const { s, jobs } = make({
      leads: [
        { siteName: '래미안', address: '' },
        { siteName: '자이', address: '' },
      ],
      jobs: ['land.pre:land.cache.q.래미안'],
    });
    await s.tick(AT10);
    expect(jobs.enqueue).toHaveBeenCalledWith(
      'naver.land-plan',
      { query: '자이', prefetch: true },
      expect.anything(),
    );
  });

  it('단지가 여럿이면 앞 단지의 평형을 받아 둔다', async () => {
    const { s, jobs } = make({
      leads: [{ siteName: '래미안', address: '' }],
      cache: {
        'land.cache.q.래미안': view([{ no: '11' }, { no: '22' }, { no: '33' }]),
        'land.cache.c.11': view([], [{ name: '84A' }]),
      },
    });
    await s.tick(AT10);
    expect(jobs.enqueue).toHaveBeenCalledWith(
      'naver.land-plan',
      { complexNo: '22', prefetch: true },
      expect.anything(),
    );
  });
});
