import { Module } from '@nestjs/common';
import { MessagingService } from './messaging.service';

/** 솔라피 문자 · 알림톡 보내기 (받는 사람 · 문구는 부르는 쪽이 정한다) */
@Module({
  providers: [MessagingService],
  exports: [MessagingService],
})
export class MessagingModule {}
