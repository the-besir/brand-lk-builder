import { Module } from '@nestjs/common';
import { WorkLib } from '../work-lib';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

/** 채팅방 (현장 채팅방 · 일반 대화방). PrismaService · AuditService · FilesService 는 전역 */
@Module({
  controllers: [ChatController],
  providers: [ChatService, WorkLib],
  exports: [ChatService],
})
export class ChatModule {}
