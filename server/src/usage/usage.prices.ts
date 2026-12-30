/**
 * AI 사용량 메뉴의 단가. 2026-12-30 기준 공개 요금.
 * - Claude: Anthropic API 요금(100만 토큰당 달러). 캐시 쓰기는 입력의 1.25배(5분 캐시), 캐시 읽기는 표의 값.
 * - 이미지: 한 장당 달러. 관리자가 화면에서 바꿀 수 있다(Setting 'ai.usage.prices').
 */
export interface TokenPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const p = (input: number, output: number, cacheRead: number): TokenPrice => ({
  input,
  output,
  cacheRead,
  cacheWrite: input * 1.25,
});

/** 모델 이름 앞부분으로 찾는다. 긴 이름부터 맞춰 본다 */
export const CLAUDE_PRICES: {
  prefix: string;
  label: string;
  price: TokenPrice;
}[] = [
  { prefix: 'claude-fable-5-2', label: 'Fable 5.2', price: p(8, 40, 0.2) },
  { prefix: 'claude-fable-5-1', label: 'Fable 5.1', price: p(10, 50, 1) },
  { prefix: 'claude-fable-5', label: 'Fable 5', price: p(10, 50, 1) },
  { prefix: 'claude-opus-5-5', label: 'Opus 5.5', price: p(4, 20, 0.2) },
  { prefix: 'claude-opus-5', label: 'Opus 5', price: p(5, 25, 0.5) },
  { prefix: 'claude-opus-4', label: 'Opus 4.x', price: p(5, 25, 0.5) },
  { prefix: 'claude-sonnet-5-5', label: 'Sonnet 5.5', price: p(2, 10, 0.1) },
  { prefix: 'claude-sonnet-5', label: 'Sonnet 5', price: p(2, 10, 0.2) },
  { prefix: 'claude-sonnet-4', label: 'Sonnet 4.x', price: p(3, 15, 0.3) },
  { prefix: 'claude-haiku-5-5', label: 'Haiku 5.5', price: p(0.1, 0.5, 0.01) },
  { prefix: 'claude-haiku-4', label: 'Haiku 4.5', price: p(1, 5, 0.1) },
];

/** 모델을 모르면 서버 기본 모델(Opus 5.5) 요금으로 본다 */
export const DEFAULT_CLAUDE = CLAUDE_PRICES.find(
  (x) => x.prefix === 'claude-opus-5-5',
)!;

export function claudePrice(model: string | null | undefined) {
  const m = (model ?? '').toLowerCase().replace(/^.*?(claude-)/, '$1');
  return (
    CLAUDE_PRICES.slice()
      .sort((a, b) => b.prefix.length - a.prefix.length)
      .find((x) => m.startsWith(x.prefix)) ?? DEFAULT_CLAUDE
  );
}

export interface Tokens {
  inputTokens: number;
  outputTokens: number;
  cacheTokens: number;
  cacheWriteTokens: number;
}

/** 토큰을 API 요금(달러)으로 */
export function tokenUsd(model: string | null | undefined, t: Tokens): number {
  const { price } = claudePrice(model);
  return (
    (t.inputTokens * price.input +
      t.outputTokens * price.output +
      t.cacheTokens * price.cacheRead +
      t.cacheWriteTokens * price.cacheWrite) /
    1_000_000
  );
}

/** 관리자가 바꿀 수 있는 값 */
export interface UsagePrices {
  /** 이미지 한 장 (달러). gemini: Nano Banana 1K, openai: gpt-image-1 medium 1536x1024 */
  render: { gemini: number; openai: number };
  /** Claude 구독료 (달러/월). 모르면 null */
  planUsd: number | null;
  /** 원화 환산 (원/달러) */
  krwPerUsd: number;
}

export const DEFAULT_PRICES: UsagePrices = {
  render: { gemini: 0.0336, openai: 0.063 },
  planUsd: null,
  krwPerUsd: 1450,
};
