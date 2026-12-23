import { Injectable, Logger } from '@nestjs/common';
import type { AiRequest, AiResult } from '@the-besir/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ClaudeClient } from './claude.client';

/** AI 호출 창구(2차 기능). server 가 Claude API 를 직접 부르고 사용량을 AiUsage 에 남긴다 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly claude: ClaudeClient,
  ) {}

  async run(req: AiRequest): Promise<AiResult> {
    const result = await this.claude.run(req);
    await this.usage(req, result);
    return result;
  }

  /** 그림 읽기 (JSON 답). 사용량은 run 과 같이 AiUsage 에 */
  async readImage(
    req: Parameters<ClaudeClient['readImage']>[0] &
      Pick<AiRequest, 'task' | 'refType' | 'refId'>,
  ) {
    const r = await this.claude.readImage(req);
    await this.usage(req, r.result);
    return r.json;
  }

  private async usage(
    req: Pick<AiRequest, 'task' | 'refType' | 'refId'>,
    result: AiResult,
  ) {
    await this.prisma.aiUsage
      .create({
        data: {
          task: req.task,
          model: result.model,
          inputTokens: result.usage?.inputTokens ?? 0,
          outputTokens: result.usage?.outputTokens ?? 0,
          cacheTokens: result.usage?.cacheReadTokens ?? 0,
          refType: req.refType,
          refId: req.refId,
        },
      })
      .catch((e: Error) =>
        this.logger.warn(`AI 사용량 기록 실패: ${e.message}`),
      );
  }
}
