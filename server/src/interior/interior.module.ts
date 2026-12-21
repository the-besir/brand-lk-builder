import { Module } from '@nestjs/common';
import { BillingService } from './billing.service';
import {
  BillingController,
  EstimatesController,
  LeadsController,
  ProjectsController,
} from './interior.controller';
import { EstimatesService } from './estimates.service';
import { LeadsService } from './leads.service';
import { ProjectsService } from './projects.service';

/** 영업 · 시공: 문의 · 상담, 견적, 현장, 수금 */
@Module({
  controllers: [
    LeadsController,
    ProjectsController,
    EstimatesController,
    BillingController,
  ],
  providers: [LeadsService, ProjectsService, EstimatesService, BillingService],
})
export class InteriorModule {}
