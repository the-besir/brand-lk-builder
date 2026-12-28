import { Injectable } from '@nestjs/common';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { LAND_KIND, landCached, landKey, type LandParams } from './land-cache';

const KST = 9 * 3_600_000;
const WEEK_MS = 7 * 86_400_000;
/** 네이버를 덜 두드리게 낮에만, 한 번에 하나씩 */
const HOURS = [8, 22] as const;
/** 이만큼 최근에 들어온 문의만 미리 찾는다 */
const RECENT_MS = 3 * 86_400_000;
/** 사람이 누른 검색(우선순위 2)보다 뒤에 */
const PRIORITY = 5;
/** 단지가 여럿 나오면 앞의 몇 개까지 평형을 미리 받아 둔다 */
const TOP_COMPLEXES = 2;

/** 문의의 3D 탭이 처음 넣어 두는 검색어와 같게 (lead-window: siteName || address) */
export const leadLandQuery = (l: {
  siteName: string | null;
  address: string;
}) => (l.siteName || l.address || '').trim().slice(0, 60);

/**
 * 네이버 부동산 미리 찾기. 루틴 시계(1분마다)가 부른다.
 * 최근 문의의 단지 이름 · 주소로 맥미니 수집기에 검색을 맡겨 두면, 상담 창 3D 탭에서
 * '네이버 부동산에서 찾기'를 누를 때 기억해 둔 결과(land-cache)가 바로 나온다.
 * 단지가 여럿이면 앞의 두 단지 평형까지 받아 둔다. 같은 검색은 7일에 한 번만 맡긴다
 */
@Injectable()
export class LandPrefetchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  async tick(now = new Date()) {
    if (!process.env.COLLECTOR_TOKEN || process.env.LAND_PREFETCH === 'off')
      return null;
    const h = new Date(now.getTime() + KST).getUTCHours();
    if (h < HOURS[0] || h >= HOURS[1]) return null;
    // 맡긴 미리 찾기가 아직 안 끝났으면 더 쌓지 않는다
    const pending = await this.prisma.job.count({
      where: {
        kind: LAND_KIND,
        priority: PRIORITY,
        status: { in: ['QUEUED', 'LEASED', 'RUNNING'] },
      },
    });
    if (pending) return null;
    const leads = await this.prisma.lead.findMany({
      where: {
        createdAt: { gte: new Date(now.getTime() - RECENT_MS) },
        status: { in: ['NEW', 'APPOINTMENT', 'SURVEY', 'QUOTED'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { siteName: true, address: true },
    });
    const seen = new Set<string>();
    for (const l of leads) {
      const query = leadLandQuery(l);
      if (query.length < 2) continue;
      const key = landKey({ query });
      if (seen.has(key)) continue;
      seen.add(key);
      const hit = await landCached(this.prisma, { query });
      if (!hit) {
        const job = await this.ask({ query }, now);
        if (job) return job;
        continue;
      }
      // 단지가 여럿이라 평형이 없으면 앞의 단지 평형을 받아 둔다
      if (hit.pyeongs.length) continue;
      for (const c of hit.complexes.slice(0, TOP_COMPLEXES)) {
        const no = (c as { no?: unknown }).no;
        if (typeof no !== 'string' || !/^\d{1,12}$/.test(no)) continue;
        if (await landCached(this.prisma, { complexNo: no })) continue;
        const job = await this.ask({ complexNo: no }, now);
        if (job) return job;
      }
    }
    return null;
  }

  /** 7일 칸마다 한 번만. 이미 맡긴 적이 있으면(결과가 없었어도) 맡기지 않는다 */
  private async ask(params: LandParams, now: Date) {
    const dedupeKey = `land.pre:${landKey(params)}:${Math.floor(now.getTime() / WEEK_MS)}`;
    const prev = await this.prisma.job.findUnique({ where: { dedupeKey } });
    if (prev) return null;
    return this.jobs.enqueue(
      LAND_KIND,
      { ...params, prefetch: true },
      { dedupeKey, maxAttempts: 1, priority: PRIORITY },
    );
  }
}
