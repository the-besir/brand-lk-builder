import { bucketKey, bucketRange, toVia } from './usage.service';
import { claudePrice, tokenUsd } from './usage.prices';

describe('AI 사용량', () => {
  it('칸은 한국 시각 기준', () => {
    // 12-30 15:30 UTC = 12-31 00:30 KST
    const at = new Date('2026-12-30T15:30:00Z');
    expect(bucketKey(at, 'day')).toBe('2026-12-31');
    expect(bucketKey(at, 'month')).toBe('2026-12');
    expect(bucketKey(new Date('2026-12-31T15:00:00Z'), 'year')).toBe('2027');
  });

  it('범위: 오늘 포함 거꾸로, 시작은 KST 자정', () => {
    const now = new Date('2026-12-30T03:00:00Z');
    const d = bucketRange(now, 'day', 3);
    expect(d.keys).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
    expect(d.from.toISOString()).toBe('2026-12-27T15:00:00.000Z');
    const m = bucketRange(now, 'month', 13);
    expect(m.keys[0]).toBe('2025-12');
    expect(m.keys.at(-1)).toBe('2026-12');
    expect(bucketRange(now, 'year', 2).keys).toEqual(['2025', '2026']);
  });

  it('실행 구분', () => {
    expect(toVia('cli')).toBe('cli');
    expect(toVia('api')).toBe('api');
    expect(toVia('server')).toBe('old');
  });

  it('모델 요금: 긴 이름 먼저, 모르면 Opus 5.5', () => {
    expect(claudePrice('claude-sonnet-5-5').label).toBe('Sonnet 5.5');
    expect(claudePrice('claude-sonnet-5').label).toBe('Sonnet 5');
    expect(claudePrice('us.anthropic.claude-haiku-5-5').label).toBe(
      'Haiku 5.5',
    );
    expect(claudePrice(null).label).toBe('Opus 5.5');
  });

  it('토큰 → 달러 (Opus 5.5: 입력 4, 출력 20, 캐시 읽기 0.2, 쓰기 5)', () => {
    const usd = tokenUsd('claude-opus-5-5', {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheTokens: 1_000_000,
      cacheWriteTokens: 1_000_000,
    });
    expect(usd).toBeCloseTo(4 + 20 + 0.2 + 5);
  });
});
