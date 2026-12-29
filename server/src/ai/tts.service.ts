import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  GOOGLE_TIERS,
  googleTiersFor,
  GoogleTts,
  type GoogleTier,
  ttsChars,
  TtsError,
} from './tts.providers';

/** 이번 달 Google 목소리 종류별로 쓴 글자 (Setting 'tts.google:YYYY-MM', 달은 Google 청구 기준 미국 태평양 시간) */
export const ttsUsageKey = (d = new Date()) =>
  'tts.google:' +
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' })
    .format(d)
    .slice(0, 7);

/**
 * 읽어주기 목소리. 글 묶음을 WAV 한 개로 만들어 base64 로 돌려준다.
 * GOOGLE_TTS_API_KEY 가 있으면 종류별 매달 무료 범위 안에서 Google Cloud 로 읽는다.
 * 키가 없거나 무료 범위를 다 썼거나 실패하면 503 → 화면이 기기 목소리로 읽는다.
 * 같은 글은 다시 부를 일이 많아 메모리에 최근 것을 둔다.
 */
@Injectable()
export class TtsService {
  private readonly logger = new Logger(TtsService.name);
  private readonly cache = new Map<string, string>();

  constructor(private readonly prisma: PrismaService) {}

  private get google() {
    const k = process.env.GOOGLE_TTS_API_KEY?.trim();
    return k ? new GoogleTts(k) : null;
  }

  async speak(texts: string[]): Promise<string> {
    const google = this.google;
    if (!google)
      throw new ServiceUnavailableException('AI 목소리 키가 없어요.');
    const text = texts.join('\n');
    const hit = this.cache.get(text);
    if (hit) return hit;

    const len = ttsChars(text);
    const tiers = googleTiersFor(await this.used(), len);
    if (!tiers.length)
      throw new ServiceUnavailableException(
        '이번 달 AI 목소리 무료 범위를 다 썼어요.',
      );
    let last: TtsError | null = null;
    for (const tier of tiers) {
      try {
        const wav = await google.speak(text, tier);
        await this.count(tier, len);
        const b64 = wav.toString('base64');
        this.cache.set(text, b64);
        if (this.cache.size > 40) this.cache.delete([...this.cache.keys()][0]);
        return b64;
      } catch (e) {
        last = e instanceof TtsError ? e : new TtsError(String(e));
        this.logger.warn(`TTS ${last.status ?? ''}: ${last.message}`);
        // 키 · 결제 문제면 다른 종류도 안 된다
        if (last.status === 401 || last.status === 403) break;
      }
    }
    throw new ServiceUnavailableException(
      `AI 목소리를 만들지 못했어요${last?.status ? ` (${last.status})` : ''}.`,
    );
  }

  /** 이번 달 종류별 사용량 */
  async usage() {
    const used = await this.used();
    return {
      on: !!this.google,
      month: ttsUsageKey().slice(-7),
      tiers: GOOGLE_TIERS.map((t) => ({ ...t, used: used[t.tier] ?? 0 })),
    };
  }

  private async used(): Promise<Partial<Record<GoogleTier, number>>> {
    const r = await this.prisma.setting.findUnique({
      where: { key: ttsUsageKey() },
    });
    return (r?.value ?? {}) as Partial<Record<GoogleTier, number>>;
  }

  /** 쓴 글자 더하기 (동시에 여러 번 와도 빠지지 않게 DB 에서 더한다) */
  private async count(tier: GoogleTier, n: number) {
    await this.prisma.$executeRaw`
      INSERT INTO "Setting" ("key", "value", "updatedAt")
      VALUES (${ttsUsageKey()}, jsonb_build_object(${tier}::text, ${n}::bigint), NOW())
      ON CONFLICT ("key") DO UPDATE SET
        "value" = jsonb_set(
          COALESCE("Setting"."value", '{}'::jsonb),
          ARRAY[${tier}::text],
          to_jsonb(COALESCE(("Setting"."value" ->> ${tier}::text)::bigint, 0) + ${n}::bigint)
        ),
        "updatedAt" = NOW()`.catch((e: Error) =>
      this.logger.warn(`TTS 글자 수 기록 실패: ${e.message}`),
    );
  }
}
