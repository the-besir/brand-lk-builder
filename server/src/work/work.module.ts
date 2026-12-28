import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { InteriorModule } from '../interior/interior.module';
import { ConsultController, SiteQrController } from './consult.controller';
import { ConsultAskService } from './consult-ask.service';
import { ConsultService } from './consult.service';
import { DriveService } from './drive.service';
import { LaborService } from './labor.service';
import { ProjxController } from './projx.controller';
import { ProjxService } from './projx.service';
import { SiteController } from './site.controller';
import { SiteService } from './site.service';
import { WorkLib } from './work-lib';

/**
 * 새 화면(2026-12-27 디자인)이 쓰는 API. 지금은 프로젝트(projx)와 작업자 출퇴근(site-qr).
 * ProjxController 를 맨 뒤에 둔다: GET projx/memos 같은 고정 주소가 GET projx/:id 에 잡히지 않게.
 */
@Module({
  imports: [InteriorModule, AiModule],
  controllers: [
    ConsultController,
    SiteQrController,
    SiteController,
    ProjxController,
  ],
  providers: [
    ProjxService,
    SiteService,
    DriveService,
    ConsultService,
    ConsultAskService,
    LaborService,
    WorkLib,
  ],
  // AI 비서(assistant)가 현장 메모를 남길 때 쓴다
  exports: [SiteService],
})
export class WorkModule {}
