import { Module } from '@nestjs/common';
import { DriveService } from './drive.service';
import { ProjxController } from './projx.controller';
import { ProjxService } from './projx.service';
import { SiteController } from './site.controller';
import { SiteService } from './site.service';
import { WorkLib } from './work-lib';

/**
 * 새 화면(2026-12-27 디자인)이 쓰는 API. 지금은 프로젝트(projx).
 * SiteController 를 ProjxController 보다 먼저 둔다: GET projx/memos 가 GET projx/:id 에 잡히지 않게.
 */
@Module({
  controllers: [SiteController, ProjxController],
  providers: [ProjxService, SiteService, DriveService, WorkLib],
})
export class WorkModule {}
