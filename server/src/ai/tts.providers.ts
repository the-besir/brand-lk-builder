/**
 * 읽어주기 목소리 (안성깍두기와 같은 방식). Claude 에는 음성 합성이 없어서 Google Cloud Text-to-Speech 를 쓴다.
 * 목소리 종류마다 매달 무료 글자 수가 따로 있어서(가격표 2026-12), 서버가 이번 달 쓴 글자를 세다가
 * 95% 에 닿으면 다음 종류로 넘어간다(tts.service.ts). 순서: WaveNet → Neural2 → Chirp 3 HD → Standard.
 * 다 쓰거나 키가 없으면 화면이 기기 목소리로 읽는다. 돈이 나가는 공급자(OpenAI 등)는 쓰지 않는다.
 */
export class TtsError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export type GoogleTier = 'wavenet' | 'neural2' | 'chirp3' | 'standard';
export const GOOGLE_TIERS: { tier: GoogleTier; label: string; free: number }[] =
  [
    { tier: 'wavenet', label: 'WaveNet', free: 4_000_000 },
    { tier: 'neural2', label: 'Neural2', free: 1_000_000 },
    { tier: 'chirp3', label: 'Chirp 3 HD', free: 1_000_000 },
    { tier: 'standard', label: 'Standard', free: 4_000_000 },
  ];
/** 무료 범위의 이만큼까지만 쓴다 (Google 이 세는 방식과 조금 달라도 넘지 않게) */
export const GOOGLE_FREE_USE = 0.95;

/** 한국어 여성 목소리. WaveNet · Neural2 · Standard 는 A, Chirp 3 HD 는 이름이 있다 */
export function googleVoiceName(tier: GoogleTier) {
  if (tier === 'chirp3') return 'ko-KR-Chirp3-HD-Autonoe';
  const kind = { wavenet: 'Wavenet', neural2: 'Neural2', standard: 'Standard' }[
    tier
  ];
  return `ko-KR-${kind}-A`;
}

/** 이번 달 쓴 글자로 이 글을 무료로 읽을 수 있는 종류들 (순서대로) */
export function googleTiersFor(
  used: Partial<Record<GoogleTier, number>>,
  len: number,
): GoogleTier[] {
  return GOOGLE_TIERS.filter(
    (t) => (used[t.tier] ?? 0) + len <= t.free * GOOGLE_FREE_USE,
  ).map((t) => t.tier);
}

/** 글자 수 (Google 은 글자 단위로 센다. 띄어쓰기 · 줄바꿈 포함) */
export const ttsChars = (text: string) => [...text].length;

export class GoogleTts {
  constructor(private readonly apiKey: string) {}

  /** 글 → WAV (LINEAR16 은 WAV 머리가 붙어 온다) */
  async speak(text: string, tier: GoogleTier): Promise<Buffer> {
    const r = await fetch(
      'https://texttospeech.googleapis.com/v1/text:synthesize',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: 'ko-KR', name: googleVoiceName(tier) },
          audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 24000 },
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!r.ok)
      throw new TtsError(
        `google ${tier}: ${(await r.text()).slice(0, 300)}`,
        r.status,
      );
    const j = (await r.json()) as { audioContent?: string };
    if (!j.audioContent) throw new TtsError(`google ${tier}: 빈 응답`);
    return Buffer.from(j.audioContent, 'base64');
  }
}
