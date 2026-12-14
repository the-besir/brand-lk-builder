import { Module } from '@nestjs/common';
import { AiService } from './ai.service';
import { ClaudeClient } from './claude.client';

@Module({ providers: [AiService, ClaudeClient], exports: [AiService] })
export class AiModule {}
