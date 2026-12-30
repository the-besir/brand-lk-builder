import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { AuditModule } from './audit/audit.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { JobsModule } from './jobs/jobs.module';
import { AiModule } from './ai/ai.module';
import { FilesModule } from './files/files.module';
import { InteriorModule } from './interior/interior.module';
import { WorkModule } from './work/work.module';
import { OfficeModule } from './work/office/office.module';
import { HomeModule } from './work/home/home.module';
import { ChatModule } from './work/chat/chat.module';
import { BoardModule } from './work/board/board.module';
import { TeamModule } from './work/team/team.module';
import { SpendModule } from './work/spend/spend.module';
import { DealModule } from './work/deal/deal.module';
import { AlarmsModule } from './work/alarms/alarms.module';
import { AssistantModule } from './work/assistant/assistant.module';

import { UsageModule } from './usage/usage.module';
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    HealthModule,
    AuditModule,
    NotificationsModule,
    AuthModule,
    UsersModule,
    ApprovalsModule,
    JobsModule,
    AiModule,
    FilesModule,
    InteriorModule,
    WorkModule,
    OfficeModule,
    HomeModule,
    ChatModule,
    BoardModule,
    TeamModule,
    SpendModule,
    DealModule,
    AlarmsModule,
    AssistantModule,
    UsageModule,
  ],
})
export class AppModule {}
