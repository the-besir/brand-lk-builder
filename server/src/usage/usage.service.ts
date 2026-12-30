import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CLAUDE_PRICES,
  DEFAULT_PRICES,
  claudePrice,
  tokenUsd,
  type UsagePrices,
} from './usage.prices';

export type UsageUnit = 'day' | 'month' | 'year';
/** cli: 구독 Claude Code · api: API 키 · old: 2026-12-30 전 기록(어느 쪽인지 안 남김) */
export type Via = 'cli' | 'api' | 'old';

export interface ClaudeSum {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** API 요금으로 계산한 달러. api 는 실제로 낸 돈, cli 는 API 였다면 낼 돈 */
  usd: number;
}
export interface ImageSum {
  done: number;
  failed: number;
  usd: number;
}
export interface Bucket {
  key: string;
  image: ImageSum;
  claude: Record<Via, ClaudeSum>;
}

const SETTING_KEY = 'ai.usage.prices';
const KST = 9 * 3600_000;
/** 단위별로 몇 칸을 보여 줄지 */
const SPAN: Record<UsageUnit, number> = { day: 31, month: 12, year: 5 };

const zeroClaude = (): ClaudeSum => ({
  calls: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  usd: 0,
});
const zeroBucket = (key: string): Bucket => ({
  key,
  image: { done: 0, failed: 0, usd: 0 },
  claude: { cli: zeroClaude(), api: zeroClaude(), old: zeroClaude() },
});

/** 한국 시각 기준 칸 이름: 2026-12-30 · 2026-12 · 2026 */
export function bucketKey(at: Date, unit: UsageUnit): string {
  const k = new Date(at.getTime() + KST).toISOString();
  return unit === 'day'
    ? k.slice(0, 10)
    : unit === 'month'
      ? k.slice(0, 7)
      : k.slice(0, 4);
}

/** 오늘을 포함해 거꾸로 n칸의 칸 이름과, 첫 칸이 시작하는 시각(UTC) */
export function bucketRange(now: Date, unit: UsageUnit, n = SPAN[unit]) {
  const k = new Date(now.getTime() + KST);
  const y = k.getUTCFullYear();
  const m = k.getUTCMonth();
  const d = k.getUTCDate();
  const keys: string[] = [];
  let from = 0;
  for (let i = n - 1; i >= 0; i--) {
    const start =
      unit === 'day'
        ? Date.UTC(y, m, d - i)
        : unit === 'month'
          ? Date.UTC(y, m - i, 1)
          : Date.UTC(y - i, 0, 1);
    if (i === n - 1) from = start - KST;
    keys.push(bucketKey(new Date(start - KST), unit));
  }
  return { keys, from: new Date(from) };
}

export const toVia = (executor: string): Via =>
  executor === 'cli' ? 'cli' : executor === 'api' ? 'api' : 'old';

/** 칸 이름이 몇 달치인지 (구독료 계산용). 일 단위 칸은 0 */
const monthsIn = (unit: UsageUnit) =>
  unit === 'month' ? 1 : unit === 'year' ? 12 : 0;

@Injectable()
export class UsageService {
  constructor(private readonly prisma: PrismaService) {}

  async prices(): Promise<UsagePrices> {
    const s = await this.prisma.setting.findUnique({
      where: { key: SETTING_KEY },
    });
    const v = (s?.value ?? {}) as Partial<UsagePrices>;
    return {
      render: { ...DEFAULT_PRICES.render, ...(v.render ?? {}) },
      planUsd: v.planUsd === undefined ? DEFAULT_PRICES.planUsd : v.planUsd,
      krwPerUsd: v.krwPerUsd ?? DEFAULT_PRICES.krwPerUsd,
    };
  }

  async setPrices(
    next: Partial<Omit<UsagePrices, 'render'>> & {
      render?: Partial<UsagePrices['render']>;
    },
    by: string,
  ) {
    const cur = await this.prices();
    const value: UsagePrices = {
      render: { ...cur.render, ...(next.render ?? {}) },
      planUsd: next.planUsd === undefined ? cur.planUsd : next.planUsd,
      krwPerUsd: next.krwPerUsd ?? cur.krwPerUsd,
    };
    await this.prisma.setting.upsert({
      where: { key: SETTING_KEY },
      create: {
        key: SETTING_KEY,
        value: value as unknown as Prisma.InputJsonValue,
        updatedBy: by,
      },
      update: {
        value: value as unknown as Prisma.InputJsonValue,
        updatedBy: by,
      },
    });
    return value;
  }

  async summary(unit: UsageUnit, now = new Date()) {
    const prices = await this.prices();
    const { keys, from } = bucketRange(now, unit);
    const buckets = new Map(keys.map((k) => [k, zeroBucket(k)]));
    const total = zeroBucket('total');
    const tasks = new Map<
      string,
      { task: string; calls: number; usd: number; via: Record<Via, number> }
    >();
    const models = new Map<
      string,
      { model: string; label: string; calls: number; usd: number }
    >();

    const [renders, usage] = await Promise.all([
      this.prisma.designTask.findMany({
        where: {
          kind: 'render',
          createdAt: { gte: from },
          status: { in: ['done', 'failed'] },
        },
        select: { status: true, input: true, createdAt: true },
      }),
      this.prisma.aiUsage.findMany({
        where: { createdAt: { gte: from } },
        select: {
          task: true,
          executor: true,
          model: true,
          inputTokens: true,
          outputTokens: true,
          cacheTokens: true,
          cacheWriteTokens: true,
          costUsd: true,
          createdAt: true,
        },
      }),
    ]);

    for (const r of renders) {
      const b = buckets.get(bucketKey(r.createdAt, unit));
      if (!b) continue;
      // 실패한 장은 이미지가 안 나와 요금이 붙지 않는다
      const provider =
        (r.input as { provider?: string } | null)?.provider === 'openai'
          ? 'openai'
          : 'gemini';
      const usd = r.status === 'done' ? prices.render[provider] : 0;
      for (const x of [b, total]) {
        if (r.status === 'done') x.image.done++;
        else x.image.failed++;
        x.image.usd += usd;
      }
    }

    for (const u of usage) {
      const b = buckets.get(bucketKey(u.createdAt, unit));
      if (!b) continue;
      const via = toVia(u.executor);
      const usd = u.costUsd ?? tokenUsd(u.model, u);
      for (const x of [b, total]) {
        const c = x.claude[via];
        c.calls++;
        c.input += u.inputTokens;
        c.output += u.outputTokens;
        c.cacheRead += u.cacheTokens;
        c.cacheWrite += u.cacheWriteTokens;
        c.usd += usd;
      }
      const t = tasks.get(u.task) ?? {
        task: u.task,
        calls: 0,
        usd: 0,
        via: { cli: 0, api: 0, old: 0 },
      };
      t.calls++;
      t.usd += usd;
      t.via[via]++;
      tasks.set(u.task, t);
      const { prefix, label } = claudePrice(u.model);
      const mk = u.model ? prefix : 'unknown';
      const m = models.get(mk) ?? {
        model: mk,
        label: u.model ? label : '모델 기록 없음',
        calls: 0,
        usd: 0,
      };
      m.calls++;
      m.usd += usd;
      models.set(mk, m);
    }

    return {
      unit,
      from: from.toISOString(),
      buckets: [...buckets.values()],
      total,
      tasks: [...tasks.values()].sort((a, b) => b.usd - a.usd),
      models: [...models.values()].sort((a, b) => b.usd - a.usd),
      /** 이 기간의 구독료(달러). 일 단위면 이번 달 1달치 */
      planUsdPerBucket:
        prices.planUsd == null ? null : prices.planUsd * monthsIn(unit),
      prices,
      priceTable: CLAUDE_PRICES.map((x) => ({ label: x.label, ...x.price })),
    };
  }
}
