import { Module } from '@nestjs/common';
import { LeadsController, ProjectsController } from './interior.controller';
import { LeadsService } from './leads.service';
import { ProjectsService } from './projects.service';

/** 영업 · 시공: 문의 · 상담과 현장 */
@Module({
  controllers: [LeadsController, ProjectsController],
  providers: [LeadsService, ProjectsService],
})
export class InteriorModule {}
