import { NaverPlaceService } from './naver-place.service';
import { OhouService } from './ohou.service';
import { CollectorService } from './collector.service';
import { SnsService } from './sns.service';
import { SnsMediaService } from './sns-media';
import { RoutinesService } from './routines.service';
import { ConnService } from './conn.service';
import { MetaOauthService } from './meta-oauth.service';
import { CompanyService } from './company.service';
import { EstimateLinkService } from './estimate-link.service';
import { ContractService } from './contract.service';
import { ChangeService } from './change.service';
import { CompletionService } from './completion.service';
import { CareService } from './care.service';
import { CloseService } from './close.service';
import { DocsService } from './docs.service';
import { PayablesService } from './payables.service';
import { VatService } from './vat.service';
import { PriceService } from './price.service';
import { OrderService } from './order.service';
import { ReceiptService } from './receipt.service';
import { BudgetService } from './budget.service';
import { WeekReportService } from './week-report.service';
import { SurveyService } from './survey.service';
import { ThrottleService } from '../auth/throttle.service';
import { InquiryService } from './inquiry.service';
import { LitlyService } from './litly.service';
import { MarketingService } from './marketing.service';
import { SalesService } from './sales.service';
import { VendorReviewService } from './vendor-review.service';
import { PunchService } from './punch.service';
import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module';
import { TeamModule } from '../work/team/team.module';
import { MessagesService } from './messages.service';
import {
  MessagesController,
  OfficeMsgsController,
} from './messages.controller';
import { BillingService } from './billing.service';
import {
  AsController,
  BillingController,
  PayController,
  MarketingController,
  SalesController,
  VendorReviewController,
  PunchController,
  InquiryController,
  ConnController,
  OhouController,
  MetaOauthController,
  CompanyController,
  EstimateViewController,
  SnsController,
  CollectorController,
  NaverPlaceController,
  DashboardController,
  TodayController,
  InspectionController,
  MonthReportController,
  EstimatesController,
  ExpensesController,
  LeadsController,
  MaterialsController,
  ProjectsController,
  CareController,
  CloseController,
  PayablesController,
  VatController,
  PriceController,
  BudgetController,
  WeekReportController,
  SurveyController,
  ScheduleController,
  ShareController,
  VendorsController,
} from './interior.controller';
import { ExpensesService } from './expenses.service';
import { FinishesService } from './finishes.service';
import { MaterialsService } from './materials.service';
import { ShareService } from './share.service';
import { DashboardService } from './dashboard.service';
import { TodayService } from './today.service';
import { WeatherModule } from '../weather/weather.module';
import { InspectionService } from './inspection.service';
import { MonthReportService } from './month-report.service';
import { AsService } from './as.service';
import { PayService } from './pay.service';
import { VendorsService } from './vendors.service';
import { ScheduleService } from './schedule.service';
import { SiteLogService } from './site-log.service';
import { EstimatesService } from './estimates.service';
import { LeadsService } from './leads.service';
import { ProjectsService } from './projects.service';
import { DesignController } from './design.controller';
import { DesignService } from './design.service';
import { DesignAiService } from './design-ai.service';
import { AiModule } from '../ai/ai.module';
import { LandPrefetchService } from './land-prefetch.service';

/** 영업 · 시공: 문의 · 상담, 견적, 현장, 수금, 공정표, 현장일지 · 사진, 협력업체, 발주 · 지출, 마감재, 고객 페이지, A/S, 급여 */
@Module({
  imports: [AiModule, WeatherModule, MessagingModule, TeamModule],
  controllers: [
    MessagesController,
    OfficeMsgsController,
    LeadsController,
    ProjectsController,
    CareController,
    CloseController,
    PayablesController,
    VatController,
    PriceController,
    BudgetController,
    WeekReportController,
    SurveyController,
    EstimatesController,
    DesignController,
    BillingController,
    ScheduleController,
    VendorsController,
    ExpensesController,
    MaterialsController,
    ShareController,
    DashboardController,
    TodayController,
    InspectionController,
    MonthReportController,
    AsController,
    PayController,
    MarketingController,
    SalesController,
    VendorReviewController,
    PunchController,
    InquiryController,
    ConnController,
    OhouController,
    MetaOauthController,
    CompanyController,
    EstimateViewController,
    SnsController,
    CollectorController,
    NaverPlaceController,
  ],
  providers: [
    MessagesService,
    DesignService,
    DesignAiService,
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
    TodayService,
    InspectionService,
    MonthReportService,
    AsService,
    PayService,
    MarketingService,
    SalesService,
    VendorReviewService,
    PunchService,
    InquiryService,
    NaverPlaceService,
    LitlyService,
    ConnService,
    OhouService,
    MetaOauthService,
    CompanyService,
    EstimateLinkService,
    ContractService,
    ChangeService,
    CompletionService,
    CareService,
    CloseService,
    DocsService,
    PayablesService,
    VatService,
    PriceService,
    OrderService,
    ReceiptService,
    BudgetService,
    WeekReportService,
    SurveyService,
    ThrottleService,
    RoutinesService,
    SnsService,
    SnsMediaService,
    CollectorService,
    LandPrefetchService,
  ],
  // 새 화면 API(work) 가 출역 원가 경고를 같이 쓰고, 거래 묶음(work/deal)이 견적 · 마감재 · 계약 · 수금 · 회사를 같이 쓴다
  exports: [
    BudgetService,
    EstimatesService,
    FinishesService,
    ContractService,
    BillingService,
    CompanyService,
  ],
})
export class InteriorModule {}
