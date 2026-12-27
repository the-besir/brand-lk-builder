import { Module } from '@nestjs/common';
import { WorkLib } from '../work-lib';
import { AlertPrefsService } from './alert-prefs.service';
import { CompanyDriveService } from './company-drive.service';
import { AlertPrefsController, OfficeController } from './office.controller';
import { OfficeLeaveService } from './office-leave.service';
import { OfficePeople } from './office-people';
import { OfficeRecordsService } from './office-records.service';
import { OfficeRequestsService } from './office-requests.service';
import { OfficeService } from './office.service';

/**
 * 사무실(office/*)과 알림 설정(notifications/preferences).
 * OfficeService 를 내보낸다: 현장 일정 판(board)의 팀 일정은 OfficeService.expand(u, from, to) 를 쓰면 된다.
 */
@Module({
  controllers: [OfficeController, AlertPrefsController],
  providers: [
    OfficeService,
    OfficeLeaveService,
    OfficeRecordsService,
    CompanyDriveService,
    OfficeRequestsService,
    AlertPrefsService,
    OfficePeople,
    WorkLib,
  ],
  exports: [OfficeService],
})
export class OfficeModule {}
