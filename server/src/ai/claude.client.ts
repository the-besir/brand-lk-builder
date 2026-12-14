import {
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import type { AiRequest, AiResult } from '@the-besir/shared';

/**
 * 이 서버에서 Claude API 를 직접 부른다.
 *
 * 인증은 브랜드 Claude Console 조직의 것을 쓴다. SDK 가 아래 순서로 찾는다.
 * - ANTHROPIC_API_KEY: Console 에서 발급한 API 키 (Cloudtype 환경변수)
 * - `ant auth login --no-browser` 로 서버에 남긴 로그인 프로필
 * 브랜드 구독(Max·Team)을 그 Console 조직에 연결하면 구독에 포함된 월 API 크레딧이 먼저 쓰인다.
 * 구독 로그인 토큰(claude setup-token)은 쓰지 않는다. 개발사가 만든 시스템에서는 허용되지 않는다.
 */
@Injectable()
export class ClaudeClient {
  private client?: Anthropic;

  constructor(private readonly config: ConfigService) {}

  private model() {
    return this.config.get<string>('AI_MODEL') || 'claude-opus-5-5';
  }

  async run(req: AiRequest): Promise<AiResult> {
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
      usage: {
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
      },
    };
  }
}
