import { Module } from '@nestjs/common';
import { AlarmsService } from './alarms.service';

/** 현장 일정 · 팀 일정 미리 알림 시계 (콘솔 알림함으로만 보낸다) */
@Module({
  providers: [AlarmsService],
})
export class AlarmsModule {}
