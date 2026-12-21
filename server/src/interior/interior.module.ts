import { Module } from '@nestjs/common';
import {
  EstimatesController,
  LeadsController,
  ProjectsController,
} from './interior.controller';
import { EstimatesService } from './estimates.service';
import { LeadsService } from './leads.service';
import { ProjectsService } from './projects.service';

/** 영업 · 시공: 문의 · 상담, 견적, 현장 */
@Module({
  controllers: [LeadsController, ProjectsController, EstimatesController],
  providers: [LeadsService, ProjectsService, EstimatesService],
})
export class InteriorModule {}
