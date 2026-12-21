import { Module } from '@nestjs/common';
import { BillingService } from './billing.service';
import {
  BillingController,
  DashboardController,
  EstimatesController,
  ExpensesController,
  LeadsController,
  MaterialsController,
  ProjectsController,
  ScheduleController,
  ShareController,
  VendorsController,
} from './interior.controller';
import { ExpensesService } from './expenses.service';
import { FinishesService } from './finishes.service';
import { MaterialsService } from './materials.service';
import { ShareService } from './share.service';
import { DashboardService } from './dashboard.service';
import { VendorsService } from './vendors.service';
import { ScheduleService } from './schedule.service';
import { SiteLogService } from './site-log.service';
import { EstimatesService } from './estimates.service';
import { LeadsService } from './leads.service';
import { ProjectsService } from './projects.service';

/** 영업 · 시공: 문의 · 상담, 견적, 현장, 수금, 공정표, 현장일지 · 사진, 협력업체, 발주 · 지출, 마감재, 고객 페이지 */
@Module({
  controllers: [
    LeadsController,
    ProjectsController,
    EstimatesController,
    BillingController,
    ScheduleController,
    VendorsController,
    ExpensesController,
    MaterialsController,
    ShareController,
    DashboardController,
  ],
  providers: [
    LeadsService,
    ProjectsService,
    EstimatesService,
    BillingService,
    ScheduleService,
    SiteLogService,
    VendorsService,
    ExpensesService,
    MaterialsService,
    FinishesService,
    ShareService,
    DashboardService,
  ],
})
export class InteriorModule {}
