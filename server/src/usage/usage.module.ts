import { Module } from '@nestjs/common';
import { MessageUsageService } from './message-usage.service';
import { MessageUsageController, UsageController } from './usage.controller';
import { UsageService } from './usage.service';

@Module({
  controllers: [UsageController, MessageUsageController],
  providers: [UsageService, MessageUsageService],
})
export class UsageModule {}
