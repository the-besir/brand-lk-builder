import { landCached, landRememberExtra } from './land-cache';
import type { PrismaService } from '../prisma/prisma.service';

/** Setting 만 흉내 낸 가짜 prisma */
function fakePrisma() {
  const rows = new Map<string, unknown>();
  return {
    rows,
    setting: {
      upsert: ({
        where,
        create,
      }: {
        where: { key: string };
        create: { value: unknown };
      }) => {
        rows.set(where.key, create.value);
        return Promise.resolve();
      },
      findUnique: ({ where }: { where: { key: string } }) =>
        Promise.resolve(
          rows.has(where.key) ? { value: rows.get(where.key) } : null,
        ),
    },
  };
}

const pyeong = (name: string) => ({
  name,
  supplyM2: 110,
  exclusiveM2: 84,
  exclusivePyeong: 25.4,
  planUrl: `https://x/${name}.jpg`,
});

describe('부동산 extra 기억', () => {
  it('단지 번호가 있고 평형이 있는 것만 단지 번호로 기억한다', async () => {
    const p = fakePrisma();
    const prisma = p as unknown as PrismaService;
    const n = await landRememberExtra(prisma, {
      complexes: [{ no: '1' }, { no: '2' }, { no: '3' }],
      extra: [
        { complex: { no: '1', name: '가' }, pyeongs: [pyeong('84A')] },
        { complex: { no: '2', name: '나' }, pyeongs: [] },
        { complex: { no: 'x' }, pyeongs: [pyeong('59')] },
      ],
    });
    expect(n).toBe(1);
    const hit = await landCached(prisma, { complexNo: '1' });
    expect(hit?.pyeongs.map((x) => x.name)).toEqual(['84A']);
    expect(hit?.complexes).toEqual([]);
    expect(await landCached(prisma, { complexNo: '2' })).toBeNull();
  });
  it('extra 가 없으면 아무것도 안 한다', async () => {
    const p = fakePrisma();
    expect(
      await landRememberExtra(p as unknown as PrismaService, { complexes: [] }),
    ).toBe(0);
    expect(p.rows.size).toBe(0);
  });
});
