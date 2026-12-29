import { Module } from '@nestjs/common';
import { AiService } from './ai.service';
import { ClaudeClient } from './claude.client';
import { TtsController } from './tts.controller';
import { TtsService } from './tts.service';

/** AI 실행(Claude) · 읽어주기 목소리(Google TTS 무료 범위) */
@Module({
  controllers: [TtsController],
  providers: [AiService, ClaudeClient, TtsService],
  exports: [AiService],
})
export class AiModule {}
