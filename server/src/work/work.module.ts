import { Module } from '@nestjs/common';
import { ProjxController } from './projx.controller';
import { ProjxService } from './projx.service';

/** 새 화면(2026-12-27 디자인)이 쓰는 API. 지금은 프로젝트(projx) */
@Module({
  controllers: [ProjxController],
  providers: [ProjxService],
})
export class WorkModule {}
