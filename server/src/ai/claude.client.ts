import {
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import type { AiRequest, AiResult } from '@the-besir/shared';
import { CliError, cliOn, runClaudeCli } from './claude-cli';

/**
 * 이 서버에서 Claude 를 부른다.
 *
 * CLAUDE_CODE_OAUTH_TOKEN(엘케이빌더 구독 토큰)이 있으면 서버에 깔린 구독 Claude Code 로 처리한다
 * (claude-cli.ts, 안성깍두기와 같은 방식). 없으면 아래 API 길로 간다.
 *
 * 인증은 브랜드 Claude Console 조직의 것을 쓴다. SDK 가 아래 순서로 찾는다.
 * - ANTHROPIC_API_KEY: Console 에서 발급한 API 키 (Cloudtype 환경변수)
 * - `ant auth login --no-browser` 로 서버에 남긴 로그인 프로필
 * 브랜드 구독(Max·Team)을 그 Console 조직에 연결하면 구독에 포함된 월 API 크레딧이 먼저 쓰인다.
 * 구독 토큰은 엘케이빌더 회사 구독 계정 것만, 엘케이빌더 직원이 쓰는 기능에만 쓴다.
 */
@Injectable()
export class ClaudeClient {
  private client?: Anthropic;

  constructor(private readonly config: ConfigService) {}

  private model() {
    return this.config.get<string>('AI_MODEL') || 'claude-opus-5-5';
  }

  async run(req: AiRequest): Promise<AiResult> {
    if (cliOn())
      return (
        await this.cli({
          system: req.instructions,
          prompt: req.input,
        })
      ).result;
    let res: Anthropic.Message;
    try {
      // 인증 정보가 없으면 생성자에서 바로 실패하므로 여기서 같이 잡는다.
      this.client ??= new Anthropic();
      res = await this.client.messages.create({
        model: this.model(),
        max_tokens: req.maxOutputTokens ?? 2048,
        ...(req.instructions ? { system: req.instructions } : {}),
        messages: [{ role: 'user', content: req.input }],
      });
    } catch (e) {
      throw new ServiceUnavailableException(
        `Claude 호출 실패: ${(e as Error).message}`,
      );
    }
    if (res.stop_reason === 'refusal') {
      throw new UnprocessableEntityException('Claude 가 응답을 거절했다.');
    }
    const text = res.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('');
    return {
      text,
      model: res.model,
      via: 'api',
      usage: {
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
      },
    };
  }

  /**
   * 그림 한 장을 읽고 정해진 JSON 모양으로 답을 받는다 (평면도 → 방 배치 등).
   * 거절(refusal)이면 서버 쪽 대체 모델(fallbacks: default)이 이어 받는다.
   */
  async readImage(req: {
    image: Buffer;
    /** 그림 또는 PDF 한 개 */
    mime:
      | 'image/jpeg'
      | 'image/png'
      | 'image/webp'
      | 'image/gif'
      | 'application/pdf';
    instructions: string;
    prompt: string;
    schema: Record<string, unknown>;
  }): Promise<{ json: unknown; result: AiResult }> {
    if (cliOn()) {
      const r = await this.cli({
        system: req.instructions,
        prompt: req.prompt,
        effort: 'high',
        image: { data: req.image, mime: req.mime },
        schema: req.schema,
      });
      return { json: r.json, result: r.result };
    }
    let res: Anthropic.Beta.BetaMessage;
    try {
      this.client ??= new Anthropic();
      res = await this.client.beta.messages.create({
        model: this.model(),
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: req.instructions,
        output_config: {
          effort: 'high',
          format: { type: 'json_schema', schema: req.schema },
        },
        messages: [
          {
            role: 'user',
            content: [
              req.mime === 'application/pdf'
                ? {
                    type: 'document',
                    source: {
                      type: 'base64',
                      media_type: 'application/pdf',
                      data: req.image.toString('base64'),
                    },
                  }
                : {
                    type: 'image',
                    source: {
                      type: 'base64',
                      media_type: req.mime,
                      data: req.image.toString('base64'),
                    },
                  },
              { type: 'text', text: req.prompt },
            ],
          },
        ],
      });
    } catch (e) {
      throw new ServiceUnavailableException(
        `Claude 호출 실패: ${(e as Error).message}`,
      );
    }
    if (res.stop_reason === 'refusal')
      throw new UnprocessableEntityException('Claude 가 응답을 거절했다.');
    if (res.stop_reason === 'max_tokens')
      throw new UnprocessableEntityException('답이 너무 길어 끊겼다.');
    const text = res.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new UnprocessableEntityException(
        'Claude 답을 JSON 으로 읽지 못했다.',
      );
    }
    return {
      json,
      result: {
        text,
        model: res.model,
        via: 'api',
        usage: {
          inputTokens: res.usage.input_tokens,
          outputTokens: res.usage.output_tokens,
          cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
        },
      },
    };
  }

  /**
   * 사진 여러 장(최대 몇 장은 부르는 쪽이 정한다)을 보고 정해진 JSON 모양으로 답을 받는다 (게시물 글쓰기 등).
   */
  async readImages(req: {
    images: {
      data: Buffer;
      mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
    }[];
    instructions: string;
    prompt: string;
    schema: Record<string, unknown>;
    effort?: 'low' | 'medium' | 'high';
  }): Promise<{ json: unknown; result: AiResult }> {
    const effort = req.effort ?? 'medium';
    if (cliOn()) {
      const r = await this.cli({
        system: req.instructions,
        prompt: req.prompt,
        effort,
        images: req.images,
        schema: req.schema,
      });
      return { json: r.json, result: r.result };
    }
    let res: Anthropic.Beta.BetaMessage;
    try {
      this.client ??= new Anthropic();
      res = await this.client.beta.messages.create({
        model: this.model(),
        max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: req.instructions,
        output_config: {
          effort,
          format: { type: 'json_schema', schema: req.schema },
        },
        messages: [
          {
            role: 'user',
            content: [
              ...req.images.map((im) => ({
                type: 'image' as const,
                source: {
                  type: 'base64' as const,
                  media_type: im.mime,
                  data: im.data.toString('base64'),
                },
              })),
              { type: 'text', text: req.prompt },
            ],
          },
        ],
      });
    } catch (e) {
      throw new ServiceUnavailableException(
        `Claude 호출 실패: ${(e as Error).message}`,
      );
    }
    if (res.stop_reason === 'refusal')
      throw new UnprocessableEntityException('Claude 가 응답을 거절했다.');
    const text = res.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new UnprocessableEntityException(
        'Claude 답을 JSON 으로 읽지 못했다.',
      );
    }
    return {
      json,
      result: {
        text,
        model: res.model,
        via: 'api',
        usage: {
          inputTokens: res.usage.input_tokens,
          outputTokens: res.usage.output_tokens,
          cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
        },
      },
    };
  }

  /** 글을 주고 정해진 JSON 모양으로 답을 받는다 (상담 요약 등) */
  async readText(req: {
    instructions: string;
    prompt: string;
    schema: Record<string, unknown>;
  }): Promise<{ json: unknown; result: AiResult }> {
    if (cliOn()) {
      const r = await this.cli({
        system: req.instructions,
        prompt: req.prompt,
        effort: 'medium',
        schema: req.schema,
      });
      return { json: r.json, result: r.result };
    }
    let res: Anthropic.Beta.BetaMessage;
    try {
      this.client ??= new Anthropic();
      res = await this.client.beta.messages.create({
        model: this.model(),
        max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: req.instructions,
        output_config: {
          effort: 'medium',
          format: { type: 'json_schema', schema: req.schema },
        },
        messages: [{ role: 'user', content: req.prompt }],
      });
    } catch (e) {
      throw new ServiceUnavailableException(
        `Claude 호출 실패: ${(e as Error).message}`,
      );
    }
    if (res.stop_reason === 'refusal')
      throw new UnprocessableEntityException('Claude 가 응답을 거절했다.');
    if (res.stop_reason === 'max_tokens')
      throw new UnprocessableEntityException('답이 너무 길어 끊겼다.');
    const text = res.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new UnprocessableEntityException(
        'Claude 답을 JSON 으로 읽지 못했다.',
      );
    }
    return {
      json,
      result: {
        text,
        model: res.model,
        via: 'api',
        usage: {
          inputTokens: res.usage.input_tokens,
          outputTokens: res.usage.output_tokens,
          cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
        },
      },
    };
  }

  /** 구독 Claude Code 길. 실패는 API 길과 같은 예외로 바꾼다 */
  private async cli(t: Parameters<typeof runClaudeCli>[0]) {
    try {
      return await runClaudeCli(t);
    } catch (e) {
      if (e instanceof CliError && e.limited)
        throw new ServiceUnavailableException(
          '구독 Claude 사용 한도에 걸렸어요. 잠시 뒤 다시 해 주세요.',
        );
      throw new ServiceUnavailableException(
        `Claude 호출 실패: ${(e as Error).message}`,
      );
    }
  }
}
