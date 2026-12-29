import { Module } from '@nestjs/common';
import { CompanyService } from '../../interior/company.service';
import { MessagingModule } from '../../messaging/messaging.module';
import { InviteService } from './invite.service';
import { TeamAccess } from './team-access';
import { TeamController } from './team.controller';
import { TeamService } from './team.service';
import { VendorReportService } from './vendor-report.service';
import { VendorTeamService } from './vendor-team.service';

/** 팀 관리 (팀원 · 직무 · 팀 · 초대 · 협력팀 · 거래처). TeamAccess 는 다른 묶음이 팀 권한을 볼 때 쓴다 */
@Module({
  imports: [MessagingModule],
  controllers: [TeamController],
  providers: [
    TeamService,
    InviteService,
    VendorTeamService,
    VendorReportService,
    TeamAccess,
    CompanyService,
  ],
  exports: [TeamAccess],
})
export class TeamModule {}
