import { NaverPlaceService } from './naver-place.service';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AdminOnly, CurrentUser, Menu, Public } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import {
  ConvertLeadDto,
  CreateLeadDto,
  CreateLogDto,
  UpdateLeadDto,
  UpdateLogDto,
  UpdateProjectDto,
} from './interior.dto';
import {
  CreateEstimateDto,
  EstimateLinkDto,
  EstimateStatusDto,
  PriceItemDto,
  SaveEstimateDto,
  TemplateDto,
  TemplateFromEstimateDto,
  UpdatePriceItemDto,
} from './estimate.dto';
import { EstimatesService } from './estimates.service';
import { EstimateLinkService } from './estimate-link.service';
import {
  CreateMilestoneDto,
  CreatePaymentDto,
  UpdatePaymentDto,
  UpdateMilestoneDto,
} from './billing.dto';
import { BillingService } from './billing.service';
import {
  AddExpenseFilesDto,
  CreateExpenseDto,
  CreateVendorDto,
  UpdateExpenseDto,
  UpdateVendorDto,
  PayExpensesDto,
  CreateOrdersDto,
  ReceiveDto,
  ResolveReceiptDto,
} from './expense.dto';
import { ExpensesService } from './expenses.service';
import { PayablesService } from './payables.service';
import { VatService } from './vat.service';
import { PriceService } from './price.service';
import { PurchaseEvidenceDto, SalesEvidenceDto } from './vat.dto';
import {
  CreateFinishDto,
  CreateMaterialDto,
  OrderFinishDto,
  UpdateFinishDto,
  UpdateMaterialDto,
} from './finish.dto';
import { FinishesService } from './finishes.service';
import { MaterialsService } from './materials.service';
import { DashboardService } from './dashboard.service';
import { TodayService } from './today.service';
import { InspectionService } from './inspection.service';
import { SaveInspectionDto } from './inspection.dto';
import { MonthReportService } from './month-report.service';
import {
  CreateWorkerDto,
  GenerateStubsDto,
  SetDayDto,
  UpdateStubDto,
  UpdateWorkerDto,
} from './pay.dto';
import { PayService } from './pay.service';
import { SetSpendDto } from './marketing.dto';
import { MarketingService } from './marketing.service';
import { PublicInquiryDto } from './inquiry.dto';
import { InquiryService } from './inquiry.service';
import {
  AccountLoginDto,
  LitlyMapDto,
  LitlySheetDto,
  NaverPlacesDto,
  UpdateAccountDto,
} from './conn.dto';
import { ConnService } from './conn.service';
import { LitlyService } from './litly.service';
import { OhouService } from './ohou.service';
import { MetaOauthService } from './meta-oauth.service';
import { CompanyService } from './company.service';
import { OrderService } from './order.service';
import { ReceiptService } from './receipt.service';
import { BudgetService } from './budget.service';
import { WeekReportService } from './week-report.service';
import { SurveyService } from './survey.service';
import { FollowSurveyDto, OpenSurveyDto, SurveyAnswerDto } from './survey.dto';
import {
  CreateWeekReportDto,
  PublishWeekReportDto,
  UpdateWeekReportDto,
} from './week-report.dto';
import { ContractService } from './contract.service';
import { ChangeService } from './change.service';
import { CompletionService } from './completion.service';
import { CareService } from './care.service';
import { CareStatusDto } from './care.dto';
import { CloseService } from './close.service';
import { DocsService } from './docs.service';
import { AddDocDto, UpdateDocDto } from './docs.dto';
import {
  CloseDto,
  MonthCloseDto,
  MonthReopenDto,
  ReopenDto,
} from './close.dto';
import { ChangeApproveDto, ChangeSignDto, SaveChangeDto } from './change.dto';
import { UpdateCompanyDto } from './company.dto';
import {
  CreateSnsPostDto,
  SnsCaptionsDto,
  SnsReplyDto,
  SnsReplySettingsDto,
  SnsTagsDto,
  UpdateSnsPostDto,
} from './sns.dto';
import { SnsService } from './sns.service';
import { DoneDto, FailDto, HeartbeatDto, LeaseDto } from './collector.dto';
import { CollectorGuard } from './collector.guard';
import { CollectorService } from './collector.service';
import { AsService } from './as.service';
import { AddAsPhotosDto, CreateAsDto, ShareAsDto, UpdateAsDto } from './as.dto';
import { UploadDto } from '../files/files.dto';
import {
  CompletionRecordDto,
  CompletionRequestDto,
  ContractRequestDto,
  ContractSignDto,
  UpdateShareDto,
} from './share.dto';
import { ShareService } from './share.service';
import { VendorsService } from './vendors.service';
import { VendorReviewService } from './vendor-review.service';
import { PunchService } from './punch.service';
import {
  AddPunchPhotosDto,
  CreatePunchDto,
  DonePunchDto,
  SharePunchDto,
  UpdatePunchDto,
} from './punch.dto';
import { SaveVendorReviewDto } from './vendor-review.dto';
import { ScheduleService } from './schedule.service';
import { SiteLogService } from './site-log.service';
import {
  AddPhotosDto,
  AutoScheduleDto,
  CreateSiteLogDto,
  CreateTaskDto,
  UpdatePhotoDto,
  UpdateSiteLogDto,
  UpdateTaskDto,
} from './site.dto';
import { LeadsService } from './leads.service';
import { SalesService } from './sales.service';
import { ProjectsService } from './projects.service';

/** 문의 · 상담 (메뉴 lead). 손님 상담 창의 상담 기록 · 일정 · 계약 전환도 여기 */
@Controller('api/v1/leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  @Menu('lead', 'READ')
  list(@Query('status') status?: string, @Query('q') q?: string) {
    return this.leads.list({ status, search: q });
  }

  /** 담당자 고르기용 계정 목록 */
  @Get('managers')
  @Menu('lead', 'READ')
  managers() {
    return this.leads.managers();
  }

  @Get(':id')
  @Menu('lead', 'READ')
  get(@Param('id') id: string) {
    return this.leads.get(id);
  }

  @Post()
  @Menu('lead', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateLeadDto) {
    return this.leads.create(u, d);
  }

  @Patch(':id')
  @Menu('lead', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateLeadDto,
  ) {
    return this.leads.update(u, id, d);
  }

  @Delete(':id')
  @Menu('lead', 'WRITE')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.leads.remove(u, id);
  }

  @Post(':id/logs')
  @Menu('lead', 'WRITE')
  addLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CreateLogDto,
  ) {
    return this.leads.addLog(u, id, d);
  }

  @Patch(':id/logs/:logId')
  @Menu('lead', 'WRITE')
  updateLog(
    @Param('id') id: string,
    @Param('logId') logId: string,
    @Body() d: UpdateLogDto,
  ) {
    return this.leads.updateLog(id, logId, d);
  }

  @Delete(':id/logs/:logId')
  @Menu('lead', 'WRITE')
  @HttpCode(204)
  removeLog(@Param('id') id: string, @Param('logId') logId: string) {
    return this.leads.removeLog(id, logId);
  }

  /** 상담 현장 열기: 손님 상담 창의 채팅 · 고객 페이지가 쓸 현장(없으면 '상담중'으로 만든다) */
  @Post(':id/project')
  @Menu('lead', 'WRITE')
  consultProject(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.leads.consultProject(u, id);
  }

  /** 계약 전환은 현장을 만드는 일이라 현장 관리 쓰기 권한도 본다(서비스 안이 아니라 메뉴 규칙 하나만 붙일 수 있어 proj 기준) */
  @Post(':id/convert')
  @Menu('proj', 'WRITE')
  convert(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ConvertLeadDto,
  ) {
    return this.leads.convert(u, id, d);
  }
}

/** 현장 관리 (메뉴 proj). 현장의 수금 회차 · 입금 기록도 여기 (현장 보기 권한이면 보고, 수정 권한이면 기록) */
@Controller('api/v1/projects')
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly billing: BillingService,
    private readonly schedule: ScheduleService,
    private readonly siteLogs: SiteLogService,
    private readonly finishes: FinishesService,
    private readonly share: ShareService,
    private readonly contracts: ContractService,
    private readonly changes: ChangeService,
    private readonly completions: CompletionService,
    private readonly docs: DocsService,
  ) {}

  /* ── 현장 문서함 ── */

  @Get(':id/docs')
  @Menu('proj', 'READ')
  docList(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.docs.list(u, id);
  }

  @Post(':id/docs')
  @Menu('proj', 'WRITE')
  docAdd(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: AddDocDto,
  ) {
    return this.docs.add(u, id, d);
  }

  @Patch(':id/docs/:did')
  @Menu('proj', 'WRITE')
  docUpdate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('did') did: string,
    @Body() d: UpdateDocDto,
  ) {
    return this.docs.update(u, id, did, d);
  }

  @Delete(':id/docs/:did')
  @Menu('proj', 'WRITE')
  docRemove(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('did') did: string,
  ) {
    return this.docs.remove(u, id, did);
  }

  /* ── 고객 페이지 링크 ── */

  @Get(':id/share')
  @Menu('proj', 'READ')
  shareStatus(@Param('id') id: string) {
    return this.share.status(id);
  }

  @Put(':id/share')
  @Menu('proj', 'WRITE')
  shareUpdate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateShareDto,
  ) {
    return this.share.update(u, id, d);
  }

  /* ── 마감재 선택 ── */

  @Get(':id/finishes')
  @Menu('proj', 'READ')
  finishList(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.finishes.list(u, id);
  }

  @Post(':id/finishes')
  @Menu('proj', 'WRITE')
  finishAdd(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CreateFinishDto,
  ) {
    return this.finishes.add(u, id, d);
  }

  /** 계약 견적에 라이브러리로 넣은 줄을 후보로 불러오기 */
  @Post(':id/finishes/import')
  @Menu('proj', 'WRITE')
  finishImport(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.finishes.importFromEstimate(u, id);
  }

  @Patch(':id/finishes/:fid')
  @Menu('proj', 'WRITE')
  finishUpdate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('fid') fid: string,
    @Body() d: UpdateFinishDto,
  ) {
    return this.finishes.update(u, id, fid, d);
  }

  @Delete(':id/finishes/:fid')
  @Menu('proj', 'WRITE')
  finishRemove(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('fid') fid: string,
  ) {
    return this.finishes.remove(u, id, fid);
  }

  /** 고객 확정 → 발주 요청(지출). 발주 · 지출 쓰기 권한은 서비스에서 본다 */
  @Post(':id/finishes/:fid/order')
  @Menu('proj', 'WRITE')
  finishOrder(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('fid') fid: string,
    @Body() d: OrderFinishDto,
  ) {
    return this.finishes.order(u, id, fid, d);
  }

  /* ── 공정표 ── */

  @Get(':id/tasks')
  @Menu('proj', 'READ')
  tasks(@Param('id') id: string) {
    return this.schedule.list(id);
  }

  @Post(':id/tasks/auto')
  @Menu('proj', 'WRITE')
  autoTasks(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: AutoScheduleDto,
  ) {
    return this.schedule.auto(u, id, d);
  }

  @Post(':id/tasks')
  @Menu('proj', 'WRITE')
  addTask(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CreateTaskDto,
  ) {
    return this.schedule.add(u, id, d);
  }

  @Patch(':id/tasks/:tid')
  @Menu('proj', 'WRITE')
  updateTask(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('tid') tid: string,
    @Body() d: UpdateTaskDto,
  ) {
    return this.schedule.update(u, id, tid, d);
  }

  @Delete(':id/tasks/:tid')
  @Menu('proj', 'WRITE')
  removeTask(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('tid') tid: string,
  ) {
    return this.schedule.remove(u, id, tid);
  }

  /* ── 현장일지 · 사진 ── */

  @Get(':id/site')
  @Menu('proj', 'READ')
  site(@Param('id') id: string) {
    return this.siteLogs.list(id);
  }

  @Post(':id/site/logs')
  @Menu('proj', 'WRITE')
  addSiteLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CreateSiteLogDto,
  ) {
    return this.siteLogs.createLog(u, id, d);
  }

  @Patch(':id/site/logs/:lid')
  @Menu('proj', 'WRITE')
  updateSiteLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('lid') lid: string,
    @Body() d: UpdateSiteLogDto,
  ) {
    return this.siteLogs.updateLog(u, id, lid, d);
  }

  @Delete(':id/site/logs/:lid')
  @Menu('proj', 'WRITE')
  removeSiteLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('lid') lid: string,
  ) {
    return this.siteLogs.removeLog(u, id, lid);
  }

  @Post(':id/site/photos')
  @Menu('proj', 'WRITE')
  addPhotos(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: AddPhotosDto,
  ) {
    return this.siteLogs.addPhotos(u, id, d);
  }

  @Patch(':id/site/photos/:pid')
  @Menu('proj', 'WRITE')
  updatePhoto(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('pid') pid: string,
    @Body() d: UpdatePhotoDto,
  ) {
    return this.siteLogs.updatePhoto(u, id, pid, d);
  }

  @Delete(':id/site/photos/:pid')
  @Menu('proj', 'WRITE')
  removePhoto(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('pid') pid: string,
  ) {
    return this.siteLogs.removePhoto(u, id, pid);
  }

  /* ── 수금 ── */

  @Get(':id/contract')
  @Menu('proj', 'READ')
  contract(@Param('id') id: string) {
    return this.contracts.get(id);
  }

  @Post(':id/contract/request')
  @Menu('proj', 'WRITE')
  requestContract(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ContractRequestDto,
  ) {
    return this.contracts.request(u, id, !!d.replace);
  }

  @Post(':id/contract/cancel')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  cancelContract(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.contracts.cancel(u, id);
  }

  /* ── 준공 확인 · 하자 보증 ── */

  @Get(':id/completion')
  @Menu('proj', 'READ')
  completion(@Param('id') id: string) {
    return this.completions.get(id);
  }

  @Post(':id/completion/request')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  requestCompletion(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CompletionRequestDto,
  ) {
    return this.completions.request(u, id, {
      completedOn: d.completedOn.slice(0, 10),
      punch: d.punch ?? [],
      replace: d.replace,
    });
  }

  @Post(':id/completion/record')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  recordCompletion(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CompletionRecordDto,
  ) {
    return this.completions.record(u, id, {
      completedOn: d.completedOn.slice(0, 10),
      punch: d.punch ?? [],
      note: d.note,
      replace: d.replace,
    });
  }

  @Post(':id/completion/cancel')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  cancelCompletion(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.completions.cancel(u, id);
  }

  /* ── 변경 · 추가 공사 ── */

  @Get(':id/changes')
  @Menu('proj', 'READ')
  changeList(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.changes.list(u, id);
  }

  @Post(':id/changes')
  @Menu('proj', 'WRITE')
  createChange(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SaveChangeDto,
  ) {
    return this.changes.create(u, id, d);
  }

  @Put(':id/changes/:cid')
  @Menu('proj', 'WRITE')
  updateChange(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('cid') cid: string,
    @Body() d: SaveChangeDto,
  ) {
    return this.changes.update(u, id, cid, d);
  }

  @Delete(':id/changes/:cid')
  @Menu('proj', 'WRITE')
  removeChange(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('cid') cid: string,
  ) {
    return this.changes.remove(u, id, cid);
  }

  @Post(':id/changes/:cid/request')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  requestChange(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('cid') cid: string,
  ) {
    return this.changes.request(u, id, cid);
  }

  @Post(':id/changes/:cid/withdraw')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  withdrawChange(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('cid') cid: string,
  ) {
    return this.changes.withdraw(u, id, cid);
  }

  @Post(':id/changes/:cid/approve')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  approveChange(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('cid') cid: string,
    @Body() d: ChangeApproveDto,
  ) {
    return this.changes.approve(u, id, cid, d.note);
  }

  @Get(':id/billing')
  @Menu('proj', 'READ')
  billingDetail(@Param('id') id: string) {
    return this.billing.detail(id);
  }

  @Post(':id/milestones/default')
  @Menu('proj', 'WRITE')
  defaultMilestones(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.billing.createDefault(u, id);
  }

  @Post(':id/milestones/redistribute')
  @Menu('proj', 'WRITE')
  redistribute(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.billing.redistribute(u, id);
  }

  @Post(':id/milestones')
  @Menu('proj', 'WRITE')
  addMilestone(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CreateMilestoneDto,
  ) {
    return this.billing.addMilestone(u, id, d);
  }

  @Patch(':id/milestones/:mid')
  @Menu('proj', 'WRITE')
  updateMilestone(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('mid') mid: string,
    @Body() d: UpdateMilestoneDto,
  ) {
    return this.billing.updateMilestone(u, id, mid, d);
  }

  @Delete(':id/milestones/:mid')
  @Menu('proj', 'WRITE')
  removeMilestone(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('mid') mid: string,
  ) {
    return this.billing.removeMilestone(u, id, mid);
  }

  @Post(':id/payments')
  @Menu('proj', 'WRITE')
  addPayment(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CreatePaymentDto,
  ) {
    return this.billing.addPayment(u, id, d);
  }

  @Patch(':id/payments/:pid')
  @Menu('proj', 'WRITE')
  updatePayment(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('pid') pid: string,
    @Body() d: UpdatePaymentDto,
  ) {
    return this.billing.updatePayment(u, id, pid, d);
  }

  @Delete(':id/payments/:pid')
  @Menu('proj', 'WRITE')
  removePayment(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('pid') pid: string,
  ) {
    return this.billing.removePayment(u, id, pid);
  }

  @Get()
  @Menu('proj', 'READ')
  list(@Query('status') status?: string, @Query('q') q?: string) {
    return this.projects.list({ status, search: q });
  }

  @Get(':id')
  @Menu('proj', 'READ')
  get(@Param('id') id: string) {
    return this.projects.get(id);
  }

  @Patch(':id')
  @Menu('proj', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateProjectDto,
  ) {
    return this.projects.update(u, id, d);
  }
}

/** 견적서 (메뉴 studio = 견적 · 상담 스튜디오). 손님 상담 창의 견적서 탭도 이 API. 원가는 canSeeCost 가 없으면 응답에서 빠진다 */
@Controller('api/v1/estimates')
export class EstimatesController {
  constructor(
    private readonly estimates: EstimatesService,
    private readonly links: EstimateLinkService,
  ) {}

  @Get()
  @Menu('studio', 'READ')
  list(
    @CurrentUser() u: AuthUser,
    @Query('leadId') leadId?: string,
    @Query('status') status?: string,
  ) {
    return this.estimates.list(u, { leadId, status });
  }

  @Get(':id')
  @Menu('studio', 'READ')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.estimates.get(u, id);
  }

  @Post()
  @Menu('studio', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateEstimateDto) {
    return this.estimates.create(u, d);
  }

  @Put(':id')
  @Menu('studio', 'WRITE')
  save(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SaveEstimateDto,
  ) {
    return this.estimates.save(u, id, d);
  }

  @Patch(':id/status')
  @Menu('studio', 'WRITE')
  status(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: EstimateStatusDto,
  ) {
    return this.estimates.setStatus(u, id, d.status);
  }

  @Delete(':id')
  @Menu('studio', 'WRITE')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.estimates.remove(u, id);
  }

  /** 손님 견적 링크 상태 */
  @Get(':id/link')
  @Menu('studio', 'READ')
  link(@Param('id') id: string) {
    return this.links.status(id);
  }

  @Put(':id/link')
  @Menu('studio', 'WRITE')
  setLink(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: EstimateLinkDto,
  ) {
    return this.links.update(u, id, d);
  }
}

/** 손님 견적 보기 (portal /e/:token, 로그인 없음) */
@Controller('api/v1/estimate-view')
export class EstimateViewController {
  constructor(private readonly links: EstimateLinkService) {}

  /** count=0: 회사에서 '열어 보기'로 연 것 · 링크 미리 보기 로봇이라 손님 열람으로 세지 않는다 */
  @Public()
  @Get(':token')
  view(@Param('token') token: string, @Query('count') count?: string) {
    return this.links.view(token, count !== '0');
  }
}

/** 수금 · 손익 (메뉴 fin, 원가 메뉴라 canSeeCost 도 필요) */
@Controller('api/v1/billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('overview')
  @Menu('fin', 'READ')
  overview() {
    return this.billing.overview();
  }
}

/** 공정 일정표 (메뉴 sched): 진행 현장 전체 간트 */
@Controller('api/v1/schedule')
export class ScheduleController {
  constructor(private readonly schedule: ScheduleService) {}

  @Get()
  @Menu('sched', 'READ')
  board(@Query('from') from?: string, @Query('to') to?: string) {
    return this.schedule.board(from, to);
  }
}

/** 협력업체 (메뉴 vend). 계좌는 원가 열람 권한이 있을 때만 응답에 들어간다 */
@Controller('api/v1/vendors')
export class VendorsController {
  constructor(private readonly vendors: VendorsService) {}

  @Get()
  @Menu('vend', 'READ')
  list(
    @CurrentUser() u: AuthUser,
    @Query('trade') trade?: string,
    @Query('all') all?: string,
  ) {
    return this.vendors.list(u, { trade, all: all === '1' });
  }

  /** 업체 고르기용 이름 목록 (공정표 · 지출 화면). 콘솔 사용자면 누구나 */
  @Get('options')
  options() {
    return this.vendors.options();
  }

  @Post()
  @Menu('vend', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateVendorDto) {
    return this.vendors.create(u, d);
  }

  @Patch(':id')
  @Menu('vend', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateVendorDto,
  ) {
    return this.vendors.update(u, id, d);
  }
}

/** 손볼 곳 · 펀치리스트 (메뉴 proj) */
/** 품질 점검표 (메뉴 proj). 공정(taskId)마다 한 장 */
@Controller('api/v1/projects/:pid/inspections')
export class InspectionController {
  constructor(private readonly ins: InspectionService) {}

  @Get()
  @Menu('proj', 'READ')
  list(@Param('pid') pid: string) {
    return this.ins.list(pid);
  }

  @Put(':taskId')
  @Menu('proj', 'WRITE')
  save(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('taskId') taskId: string,
    @Body() d: SaveInspectionDto,
  ) {
    return this.ins.save(u, pid, taskId, d);
  }

  @Post(':taskId/reopen')
  @Menu('proj', 'WRITE')
  reopen(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('taskId') taskId: string,
  ) {
    return this.ins.reopen(u, pid, taskId);
  }

  @Delete(':taskId/photos/:photoId')
  @Menu('proj', 'WRITE')
  removePhoto(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('taskId') taskId: string,
    @Param('photoId') photoId: string,
  ) {
    return this.ins.removePhoto(u, pid, taskId, photoId);
  }

  /** 점검표 지우기 (id 는 점검표 id: 공정이 지워진 것도 지울 수 있게) */
  @Delete('sheet/:id')
  @Menu('proj', 'WRITE')
  remove(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
  ) {
    return this.ins.remove(u, pid, id);
  }
}

@Controller('api/v1/projects/:pid/punch')
export class PunchController {
  constructor(private readonly punch: PunchService) {}

  @Get()
  @Menu('proj', 'READ')
  list(@Param('pid') pid: string) {
    return this.punch.list(pid);
  }

  @Post()
  @Menu('proj', 'WRITE')
  create(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Body() d: CreatePunchDto,
  ) {
    return this.punch.create(u, pid, d);
  }

  @Patch(':id')
  @Menu('proj', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
    @Body() d: UpdatePunchDto,
  ) {
    return this.punch.update(u, pid, id, d);
  }

  @Post(':id/done')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  done(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
    @Body() d: DonePunchDto,
  ) {
    return this.punch.done(u, pid, id, d);
  }

  @Post(':id/reopen')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  reopen(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
  ) {
    return this.punch.reopen(u, pid, id);
  }

  @Post(':id/photos')
  @Menu('proj', 'WRITE')
  @HttpCode(200)
  addPhotos(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
    @Body() d: AddPunchPhotosDto,
  ) {
    return this.punch.addPhotos(u, pid, id, d);
  }

  @Delete(':id/photos/:photoId')
  @Menu('proj', 'WRITE')
  removePhoto(
    @Param('pid') pid: string,
    @Param('id') id: string,
    @Param('photoId') photoId: string,
  ) {
    return this.punch.removePhoto(pid, id, photoId);
  }

  @Delete(':id')
  @Menu('proj', 'WRITE')
  remove(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
  ) {
    return this.punch.remove(u, pid, id);
  }
}

/** 협력업체 평가 (현장 proj 또는 협력업체 vend 권한, 서비스에서 확인) */
@Controller('api/v1/vendor-reviews')
export class VendorReviewController {
  constructor(private readonly reviews: VendorReviewService) {}

  @Get()
  list(
    @CurrentUser() u: AuthUser,
    @Query('projectId') projectId?: string,
    @Query('vendorId') vendorId?: string,
  ) {
    return this.reviews.list(u, { projectId, vendorId });
  }

  /** 평가 기다림 (공정 끝난 지 60일 안) */
  @Get('pending')
  pending(@CurrentUser() u: AuthUser, @Query('projectId') projectId?: string) {
    return this.reviews.pending(u, projectId);
  }

  @Post()
  @HttpCode(200)
  save(@CurrentUser() u: AuthUser, @Body() d: SaveVendorReviewDto) {
    return this.reviews.save(u, d);
  }

  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.reviews.remove(u, id);
  }
}

/** 견적 단가표 · 표준 견적 템플릿 (메뉴 mat), 견적 편집에서 꺼내 쓰기 (studio) */
@Controller('api/v1/price')
export class PriceController {
  constructor(private readonly price: PriceService) {}

  @Get('catalog')
  @Menu('studio', 'READ')
  catalog(@CurrentUser() u: AuthUser) {
    return this.price.catalog(u);
  }

  @Get('items')
  @Menu('mat', 'READ')
  items(@CurrentUser() u: AuthUser, @Query('all') all?: string) {
    return this.price.items(u, all === '1');
  }

  @Post('items')
  @Menu('mat', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: PriceItemDto) {
    return this.price.create(u, d);
  }

  @Post('items/import')
  @Menu('mat', 'WRITE')
  @HttpCode(200)
  importItems(@CurrentUser() u: AuthUser) {
    return this.price.importFromEstimates(u);
  }

  @Patch('items/:id')
  @Menu('mat', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdatePriceItemDto,
  ) {
    return this.price.update(u, id, d);
  }

  @Delete('items/:id')
  @Menu('mat', 'WRITE')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.price.remove(u, id);
  }

  @Get('templates')
  @Menu('mat', 'READ')
  templates(@CurrentUser() u: AuthUser, @Query('all') all?: string) {
    return this.price.templates(u, all === '1');
  }

  @Post('templates')
  @Menu('mat', 'WRITE')
  createTemplate(@CurrentUser() u: AuthUser, @Body() d: TemplateDto) {
    return this.price.createTemplate(u, d);
  }

  @Post('templates/from-estimate')
  @Menu('mat', 'WRITE')
  fromEstimate(@CurrentUser() u: AuthUser, @Body() d: TemplateFromEstimateDto) {
    return this.price.fromEstimate(u, d.estimateId, d.name ?? '');
  }

  @Put('templates/:id')
  @Menu('mat', 'WRITE')
  updateTemplate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: TemplateDto,
  ) {
    return this.price.updateTemplate(u, id, d);
  }

  @Delete('templates/:id')
  @Menu('mat', 'WRITE')
  removeTemplate(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.price.removeTemplate(u, id);
  }
}

/** 세금계산서 · 부가세 정리: 수금 · 손익 메뉴 (원가 메뉴라 canSeeCost 도 필요) */
@Controller('api/v1/vat')
export class VatController {
  constructor(private readonly vat: VatService) {}

  @Get()
  @Menu('fin', 'READ')
  quarter(@Query('year') year: string, @Query('q') q: string) {
    return this.vat.quarter(Number(year), Number(q));
  }

  @Patch('payments/:id')
  @Menu('fin', 'WRITE')
  sales(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SalesEvidenceDto,
  ) {
    return this.vat.setSales(u, id, d);
  }

  @Patch('expenses/:id')
  @Menu('fin', 'WRITE')
  purchase(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: PurchaseEvidenceDto,
  ) {
    return this.vat.setPurchase(u, id, d.evidence);
  }
}

/** 협력업체 지급 일정 · 월별 정산 (메뉴 exp + 원가 권한, 서비스에서 확인) */
@Controller('api/v1/payables')
export class PayablesController {
  constructor(private readonly payables: PayablesService) {}

  @Get()
  @Menu('exp', 'READ')
  list(@CurrentUser() u: AuthUser) {
    return this.payables.list(u);
  }

  @Get('month')
  @Menu('exp', 'READ')
  month(@CurrentUser() u: AuthUser, @Query('month') month: string) {
    return this.payables.month(u, month ?? '');
  }

  @Post('pay')
  @Menu('exp', 'WRITE')
  @HttpCode(200)
  pay(@CurrentUser() u: AuthUser, @Body() d: PayExpensesDto) {
    return this.payables.pay(u, d);
  }
}

/** 발주 · 지출 (메뉴 exp) */
@Controller('api/v1/expenses')
export class ExpensesController {
  constructor(
    private readonly expenses: ExpensesService,
    private readonly orders: OrderService,
    private readonly receipts: ReceiptService,
  ) {}

  @Get('issues')
  @Menu('exp', 'READ')
  issues() {
    return this.receipts.issues();
  }

  @Post(':id/receive')
  @Menu('exp', 'WRITE')
  receive(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ReceiveDto,
  ) {
    return this.receipts.receive(u, id, d);
  }

  @Post(':id/receive/resolve')
  @Menu('exp', 'WRITE')
  resolveReceipt(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ResolveReceiptDto,
  ) {
    return this.receipts.resolve(u, id, d);
  }

  @Get()
  @Menu('exp', 'READ')
  list(
    @CurrentUser() u: AuthUser,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
    @Query('vendorId') vendorId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.expenses.list(u, { projectId, status, vendorId, from, to });
  }

  @Post()
  @Menu('exp', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateExpenseDto) {
    return this.expenses.create(u, d);
  }

  @Patch(':id')
  @Menu('exp', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateExpenseDto,
  ) {
    return this.expenses.update(u, id, d);
  }

  @Delete(':id')
  @Menu('exp', 'WRITE')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.expenses.remove(u, id);
  }

  @Get(':id/sheet')
  @Menu('exp', 'READ')
  sheet(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.orders.sheet(u, id);
  }

  @Get('plan/:projectId')
  @Menu('exp', 'READ')
  plan(@CurrentUser() u: AuthUser, @Param('projectId') projectId: string) {
    return this.orders.plan(u, projectId);
  }

  @Post('plan/:projectId')
  @Menu('exp', 'WRITE')
  createOrders(
    @CurrentUser() u: AuthUser,
    @Param('projectId') projectId: string,
    @Body() d: CreateOrdersDto,
  ) {
    return this.orders.create(u, projectId, d);
  }

  @Post(':id/files')
  @Menu('exp', 'WRITE')
  addFiles(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: AddExpenseFilesDto,
  ) {
    return this.expenses.addFiles(u, id, d);
  }

  @Delete(':id/files/:fid')
  @Menu('exp', 'WRITE')
  removeFile(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('fid') fid: string,
  ) {
    return this.expenses.removeFile(u, id, fid);
  }
}

/** 마감재 라이브러리 (메뉴 mat). 원가는 원가 열람 권한이 있을 때만 응답에 들어간다 */
@Controller('api/v1/materials')
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  @Get()
  @Menu('mat', 'READ')
  list(
    @CurrentUser() u: AuthUser,
    @Query('category') category?: string,
    @Query('q') q?: string,
    @Query('all') all?: string,
  ) {
    return this.materials.list(u, { category, q, all: all === '1' });
  }

  /** 현장 마감재 탭에서 고르기용 (사용 중인 품목). 콘솔 사용자면 누구나 */
  @Get('options')
  options(@CurrentUser() u: AuthUser, @Query('category') category?: string) {
    return this.materials.list(u, { category });
  }

  @Post()
  @Menu('mat', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateMaterialDto) {
    return this.materials.create(u, d);
  }

  @Patch(':id')
  @Menu('mat', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateMaterialDto,
  ) {
    return this.materials.update(u, id, d);
  }
}

/** 고객 페이지 (로그인 없음, portal /p/:token 이 서버에서 부른다) */
@Controller('api/v1/share')
export class ShareController {
  constructor(private readonly share: ShareService) {}

  @Public()
  @Get(':token')
  view(@Param('token') token: string, @Query('count') count?: string) {
    return this.share.view(token, count !== '0');
  }

  /** 링크 미리 보기 카드 (카톡 등). 열람으로 세지 않는다 */
  @Public()
  @Get(':token/card')
  card(@Param('token') token: string) {
    return this.share.card(token);
  }

  /** 손님 A/S 사진 올릴 자리 (사진만, 50MB 까지) */
  @Public()
  @Post(':token/upload')
  upload(@Param('token') token: string, @Body() d: UploadDto) {
    return this.share.asUpload(token, d);
  }

  /** 손님이 적는 손볼 곳 (준공 전, 사진은 :token/upload 로) */
  @Public()
  @Post(':token/punch')
  createPunch(@Param('token') token: string, @Body() d: SharePunchDto) {
    return this.share.punchCreate(token, d);
  }

  @Public()
  @Post(':token/as')
  createAs(@Param('token') token: string, @Body() d: ShareAsDto) {
    return this.share.asCreate(token, d);
  }

  @Public()
  @Post(':token/contract/sign')
  @HttpCode(200)
  signContract(
    @Param('token') token: string,
    @Body() d: ContractSignDto,
    @Req() req: Request,
  ) {
    return this.share.signContract(
      token,
      d,
      req.ip ?? null,
      req.headers['user-agent'] ?? null,
    );
  }

  @Public()
  @Post(':token/completion/sign')
  @HttpCode(200)
  signCompletion(
    @Param('token') token: string,
    @Body() d: ContractSignDto,
    @Req() req: Request,
  ) {
    return this.share.signCompletion(
      token,
      d,
      req.ip ?? null,
      req.headers['user-agent'] ?? null,
    );
  }

  @Public()
  @Post(':token/changes/:cid/sign')
  @HttpCode(200)
  signChange(
    @Param('token') token: string,
    @Param('cid') cid: string,
    @Body() d: ChangeSignDto,
    @Req() req: Request,
  ) {
    return this.share.signChange(
      token,
      cid,
      d,
      req.ip ?? null,
      req.headers['user-agent'] ?? null,
    );
  }

  @Public()
  @Post(':token/survey')
  @HttpCode(200)
  survey(
    @Param('token') token: string,
    @Body() d: SurveyAnswerDto,
    @Req() req: Request,
  ) {
    return this.share.surveyAnswer(token, d, req.ip ?? null);
  }

  @Public()
  @Post(':token/survey/review')
  @HttpCode(200)
  surveyReview(@Param('token') token: string) {
    return this.share.surveyReview(token);
  }

  @Public()
  @Post(':token/finishes/:fid/confirm')
  @HttpCode(200)
  confirm(@Param('token') token: string, @Param('fid') fid: string) {
    return this.share.confirmFinish(token, fid);
  }
}

/** 사후 관리 (준공 뒤 연락): A/S 메뉴 */
@Controller('api/v1/care')
export class CareController {
  constructor(private readonly care: CareService) {}

  @Get()
  @Menu('as', 'READ')
  list() {
    return this.care.list();
  }

  @Post(':id/status')
  @Menu('as', 'WRITE')
  @HttpCode(200)
  setStatus(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CareStatusDto,
  ) {
    return this.care.setStatus(
      u,
      id,
      d.status as 'OPEN' | 'DONE' | 'SKIPPED',
      d.note,
    );
  }
}

/** 현장 마감 정산: 수금 · 손익 메뉴 (원가 메뉴라 canSeeCost 도 필요) */
@Controller('api/v1/close')
export class CloseController {
  constructor(private readonly closes: CloseService) {}

  @Get()
  @Menu('fin', 'READ')
  list(@Query('year') year?: string) {
    return this.closes.list(year);
  }

  @Get(':projectId')
  @Menu('fin', 'READ')
  get(@Param('projectId') id: string) {
    return this.closes.get(id);
  }

  @Post(':projectId')
  @Menu('fin', 'WRITE')
  @HttpCode(200)
  close(
    @CurrentUser() u: AuthUser,
    @Param('projectId') id: string,
    @Body() d: CloseDto,
  ) {
    return this.closes.close(u, id, d);
  }

  @Post(':projectId/reopen')
  @Menu('fin', 'WRITE')
  @HttpCode(200)
  reopen(
    @CurrentUser() u: AuthUser,
    @Param('projectId') id: string,
    @Body() d: ReopenDto,
  ) {
    return this.closes.reopen(u, id, d.note);
  }
}

/** 대시보드. 콘솔 사용자 누구나, 묶음은 메뉴 권한대로 */
@Controller('api/v1/dashboard')
export class DashboardController {
  constructor(private readonly dash: DashboardService) {}

  @Get()
  get(@CurrentUser() u: AuthUser) {
    return this.dash.get(u);
  }
}

/** 월마감 리포트 (메뉴 fin, 원가 권한은 서비스가 본다) */
@Controller('api/v1/month-report')
export class MonthReportController {
  constructor(private readonly months: MonthReportService) {}

  @Get()
  @Menu('fin', 'READ')
  get(@CurrentUser() u: AuthUser, @Query('month') month?: string) {
    return this.months.get(u, month);
  }

  @Post('close')
  @Menu('fin', 'WRITE')
  close(@CurrentUser() u: AuthUser, @Body() d: MonthCloseDto) {
    return this.months.close(u, d.month, d.note);
  }

  @Post('reopen')
  @Menu('fin', 'WRITE')
  reopen(@CurrentUser() u: AuthUser, @Body() d: MonthReopenDto) {
    return this.months.reopen(u, d.month, d.note);
  }
}

/** 오늘 현장 (현장 담당 하루 화면). 현장 메뉴 READ 는 서비스가 본다 */
@Controller('api/v1/today')
export class TodayController {
  constructor(private readonly today: TodayService) {}

  @Get()
  get(@CurrentUser() u: AuthUser, @Query('scope') scope?: string) {
    return this.today.get(u, scope);
  }
}

/** A/S (메뉴 as) */
@Controller('api/v1/as')
export class AsController {
  constructor(private readonly as: AsService) {}

  @Get()
  @Menu('as', 'READ')
  list(
    @CurrentUser() u: AuthUser,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
    @Query('open') open?: string,
  ) {
    return this.as.list(u, { projectId, status, open: open === '1' });
  }

  @Post()
  @Menu('as', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateAsDto) {
    return this.as.create(u, d);
  }

  @Patch(':id')
  @Menu('as', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateAsDto,
  ) {
    return this.as.update(u, id, d);
  }

  @Delete(':id')
  @Menu('as', 'WRITE')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.as.remove(u, id);
  }

  @Post(':id/photos')
  @Menu('as', 'WRITE')
  addPhotos(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: AddAsPhotosDto,
  ) {
    return this.as.addPhotos(u, id, d);
  }

  @Delete(':id/photos/:pid')
  @Menu('as', 'WRITE')
  removePhoto(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('pid') pid: string,
  ) {
    return this.as.removePhoto(u, id, pid);
  }
}

/** 급여 관리 (메뉴 pay, 원가 메뉴) */
@Controller('api/v1/pay')
export class PayController {
  constructor(private readonly pay: PayService) {}

  @Get('workers')
  @Menu('pay', 'READ')
  workers(@Query('all') all?: string) {
    return this.pay.workers(all === '1');
  }

  @Post('workers')
  @Menu('pay', 'WRITE')
  createWorker(@CurrentUser() u: AuthUser, @Body() d: CreateWorkerDto) {
    return this.pay.createWorker(u, d);
  }

  @Patch('workers/:id')
  @Menu('pay', 'WRITE')
  updateWorker(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateWorkerDto,
  ) {
    return this.pay.updateWorker(u, id, d);
  }

  @Get('days')
  @Menu('pay', 'READ')
  days(@Query('month') month: string) {
    return this.pay.days(month);
  }

  @Put('days')
  @Menu('pay', 'WRITE')
  setDay(@CurrentUser() u: AuthUser, @Body() d: SetDayDto) {
    return this.pay.setDay(u, d);
  }

  @Get('stubs')
  @Menu('pay', 'READ')
  stubs(@Query('month') month: string) {
    return this.pay.stubs(month);
  }

  @Post('stubs/generate')
  @Menu('pay', 'WRITE')
  generate(@CurrentUser() u: AuthUser, @Body() d: GenerateStubsDto) {
    return this.pay.generate(u, d.month);
  }

  @Patch('stubs/:id')
  @Menu('pay', 'WRITE')
  updateStub(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateStubDto,
  ) {
    return this.pay.updateStub(u, id, d);
  }

  @Delete('stubs/:id')
  @Menu('pay', 'WRITE')
  removeStub(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.pay.removeStub(u, id);
  }
}

/** 영업 현황 (메뉴 lead): 담당자별 성과 · 걸린 날 · 놓친 단계 · 연락 끊긴 문의 */
@Controller('api/v1/sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  @Menu('lead', 'READ')
  overview(
    @CurrentUser() u: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.sales.overview(u, from, to);
  }
}

/** 마케팅 대시보드 (메뉴 mkt): 채널별 문의 → 계약 전환과 광고비 */
@Controller('api/v1/marketing')
export class MarketingController {
  constructor(private readonly mkt: MarketingService) {}

  @Get()
  @Menu('mkt', 'READ')
  overview(@Query('from') from?: string, @Query('to') to?: string) {
    return this.mkt.overview(from, to);
  }

  @Put('spend')
  @Menu('mkt', 'WRITE')
  setSpend(@CurrentUser() u: AuthUser, @Body() d: SetSpendDto) {
    return this.mkt.setSpend(u, d);
  }
}

/** 공개 문의 폼 (portal /inquiry 가 서버에서 부른다) · 문의 폼 링크 화면의 최근 접수 (메뉴 chan) */
@Controller('api/v1/inquiry')
export class InquiryController {
  constructor(private readonly inquiry: InquiryService) {}

  @Public()
  @Post()
  @HttpCode(200)
  submit(@Body() d: PublicInquiryDto) {
    return this.inquiry.submit(d);
  }

  @Get('recent')
  @Menu('chan', 'READ')
  recent() {
    return this.inquiry.recent();
  }
}

/** 회사 정보 · 견적 문구: 보기는 콘솔 누구나(인쇄에 씀), 고치기는 대표 · 운영자 */
@Controller('api/v1/company')
export class CompanyController {
  constructor(private readonly company: CompanyService) {}

  @Get()
  get() {
    return this.company.get();
  }

  @Put()
  @AdminOnly()
  update(@CurrentUser() u: AuthUser, @Body() d: UpdateCompanyDto) {
    return this.company.update(u, d);
  }
}

/** 연결 (메뉴 conn): 서버 설정 · 외부 계정 상태 */
/** 네이버 플레이스: 개발사 계정 하나 + 플레이스 주소로 연동 (연결 화면) */
@Controller('api/v1/naver-place')
export class NaverPlaceController {
  constructor(private readonly naver: NaverPlaceService) {}

  @Get()
  @Menu('conn', 'READ')
  status() {
    return this.naver.status();
  }

  @Put('places')
  @Menu('conn', 'WRITE')
  places(@CurrentUser() u: AuthUser, @Body() d: NaverPlacesDto) {
    return this.naver.setPlaces(u, d.urls);
  }

  /** 맥미니 로그인 다시 */
  @Post('login')
  @HttpCode(200)
  @Menu('conn', 'WRITE')
  login() {
    return this.naver.login();
  }

  /** 플레이스 연동 확인 (개발사 계정이 가져올 수 있는 플레이스 목록) */
  @Post('check')
  @HttpCode(200)
  @Menu('conn', 'WRITE')
  check() {
    return this.naver.checkBizes();
  }

  @Get('jobs/:id')
  @Menu('conn', 'READ')
  job(@Param('id') id: string) {
    return this.naver.job(id);
  }
}

@Controller('api/v1/conn')
export class ConnController {
  constructor(
    private readonly conn: ConnService,
    private readonly litly: LitlyService,
  ) {}

  @Get()
  @Menu('conn', 'READ')
  overview() {
    return this.conn.overview();
  }

  @Patch('accounts/:kind')
  @Menu('conn', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('kind') kind: string,
    @Body() d: UpdateAccountDto,
  ) {
    return this.conn.update(u, kind, d);
  }

  @Put('accounts/:kind/login')
  @Menu('conn', 'WRITE')
  setLogin(
    @CurrentUser() u: AuthUser,
    @Param('kind') kind: string,
    @Body() d: AccountLoginDto,
  ) {
    return this.conn.setLogin(u, kind, d);
  }

  @Delete('accounts/:kind/login')
  @Menu('conn', 'WRITE')
  clearLogin(@CurrentUser() u: AuthUser, @Param('kind') kind: string) {
    return this.conn.clearLogin(u, kind);
  }

  /** 리틀리: 문의가 적히는 구글 시트 주소를 넣고 바로 한 번 읽어 본다 */
  @Put('litly/sheet')
  @Menu('conn', 'WRITE')
  async litlySheet(@CurrentUser() u: AuthUser, @Body() d: LitlySheetDto) {
    const r = await this.litly.connect(u, d.url);
    return { ...(await this.conn.overview()), result: r };
  }

  @Delete('litly/sheet')
  @Menu('conn', 'WRITE')
  async litlyOff(@CurrentUser() u: AuthUser) {
    await this.litly.disconnect(u);
    return this.conn.overview();
  }

  /** 리틀리: 칸 맞추기 저장하고 바로 한 번 읽기 */
  @Put('litly/map')
  @Menu('conn', 'WRITE')
  async litlyMap(@CurrentUser() u: AuthUser, @Body() d: LitlyMapDto) {
    const r = await this.litly.setMap(u, { ...d });
    return { ...(await this.conn.overview()), result: r };
  }

  /** 리틀리: 지금 가져오기 */
  @Post('litly/fetch')
  @Menu('conn', 'WRITE')
  async litlyNow() {
    const r = await this.litly.now();
    return { ...(await this.conn.overview()), result: r };
  }
}

/** 오늘의집 (메뉴 ohou): 가져온 상담 신청 · 가져오기 상태 · 지금 가져오기 */
@Controller('api/v1/ohou')
export class OhouController {
  constructor(private readonly ohou: OhouService) {}

  @Get()
  @Menu('ohou', 'READ')
  overview() {
    return this.ohou.overview();
  }

  @Post('fetch')
  @HttpCode(200)
  @Menu('ohou', 'WRITE')
  fetchNow() {
    return this.ohou.fetchNow();
  }
}

/** 인스타 · 스레드 로그인 연결 (메뉴 conn). 돌아오는 곳(callback)은 Meta 가 브라우저로 부르므로 로그인 없이 */
@Controller('api/v1/meta-oauth')
export class MetaOauthController {
  constructor(
    private readonly meta: MetaOauthService,
    private readonly conn: ConnService,
  ) {}

  /** Meta 로그인 주소 */
  @Post(':ch/start')
  @Menu('conn', 'WRITE')
  start(
    @CurrentUser() u: AuthUser,
    @Param('ch') ch: string,
    @Req() req: Request,
  ) {
    const proto =
      String(req.headers['x-forwarded-proto'] ?? '').split(',')[0] ||
      req.protocol;
    return this.meta.start(u, ch, `${proto}://${req.get('host')}`);
  }

  @Public()
  @Get(':ch/callback')
  async callback(
    @Param('ch') ch: string,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Query('error_description') desc: string | undefined,
    @Res() res: Response,
  ) {
    res.redirect(
      await this.meta.callback(
        ch,
        code,
        state,
        error ? (error === 'access_denied' ? error : desc || error) : undefined,
      ),
    );
  }

  @Delete(':ch')
  @Menu('conn', 'WRITE')
  async disconnect(@CurrentUser() u: AuthUser, @Param('ch') ch: string) {
    await this.meta.disconnect(u, ch);
    return this.conn.overview();
  }
}

/** 인스타 · 스레드 (메뉴 insta): 게시물(피드 · 릴스 · 스토리 · 스레드) · 댓글 */
@Controller('api/v1/sns')
export class SnsController {
  constructor(
    private readonly sns: SnsService,
    private readonly naver: NaverPlaceService,
  ) {}

  @Get()
  @Menu('insta', 'READ')
  list() {
    return this.sns.list();
  }

  @Get('projects')
  @Menu('insta', 'READ')
  projects() {
    return this.sns.projects();
  }

  @Get('projects/:id/photos')
  @Menu('insta', 'READ')
  photos(@Param('id') id: string) {
    return this.sns.photos(id);
  }

  /** AI 캡션 3안 */
  @Post('captions')
  @HttpCode(200)
  @Menu('insta', 'WRITE')
  captions(@Body() d: SnsCaptionsDto) {
    return this.sns.captions(d);
  }

  @Get('comments')
  @Menu('insta', 'READ')
  comments(
    @Query('status') status?: string,
    @Query('channel') channel?: string,
  ) {
    return this.sns.comments({ status, channel });
  }

  /** 게시물 해시태그: 작성 창에서 넣고 빼면 바로 저장, 새 게시물에 그대로 (5개까지) */
  @Get('tags')
  @Menu('insta', 'READ')
  postTags() {
    return this.sns.postTags();
  }

  @Put('tags')
  @Menu('insta', 'WRITE')
  savePostTags(@CurrentUser() u: AuthUser, @Body() d: SnsTagsDto) {
    return this.sns.savePostTags(u, d.tags);
  }

  /** 댓글 답글 설정 (말투 · 자동 답글). 자동 답글은 기본 꺼짐 */
  @Get('comments/settings')
  @Menu('insta', 'READ')
  replySettings() {
    return this.sns.replySettings();
  }

  @Put('comments/settings')
  @Menu('insta', 'WRITE')
  saveReplySettings(
    @CurrentUser() u: AuthUser,
    @Body() d: SnsReplySettingsDto,
  ) {
    return this.sns.saveReplySettings(u, d);
  }

  /** 지금 댓글 가져오기 (+ AI 초안) */
  @Post('comments/sync')
  @HttpCode(200)
  @Menu('insta', 'WRITE')
  async syncComments() {
    const r = await this.sns.syncComments();
    if (r.fresh) await this.sns.draftReplies();
    // 네이버 리뷰는 맥미니가 읽어 온다: 지금 한 번 맡기고, 들어오면 1시간 주기 초안에서 AI 가 쓴다
    const nv = await this.naver.reviewsNow().catch(() => 0);
    return { ...r, nv };
  }

  @Post('comments/:id/reply')
  @HttpCode(200)
  @Menu('insta', 'WRITE')
  reply(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SnsReplyDto,
  ) {
    return this.sns.reply(u, id, d.body.trim());
  }

  @Post('comments/:id/draft')
  @HttpCode(200)
  @Menu('insta', 'WRITE')
  redraft(@Param('id') id: string) {
    return this.sns.redraft(id);
  }

  @Post('comments/:id/skip')
  @HttpCode(200)
  @Menu('insta', 'WRITE')
  skip(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.sns.skip(u, id, true);
  }

  @Post('comments/:id/unskip')
  @HttpCode(200)
  @Menu('insta', 'WRITE')
  unskip(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.sns.skip(u, id, false);
  }

  @Post()
  @Menu('insta', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateSnsPostDto) {
    return this.sns.create(u, d);
  }

  @Patch(':id')
  @Menu('insta', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateSnsPostDto,
  ) {
    return this.sns.update(u, id, d);
  }

  /** 예약은 취소, 그 밖은 지우기 */
  @Delete(':id')
  @Menu('insta', 'WRITE')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.sns.remove(u, id);
  }

  /** 실패한 곳만 다시 올리기 */
  @Post(':id/retry')
  @HttpCode(200)
  @Menu('insta', 'WRITE')
  retry(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.sns.retry(u, id);
  }
}

/** 맥미니 수집기 전용 (로그인 대신 COLLECTOR_TOKEN). 규격: the-besir-collector/docs/CONTRACT.md v1 */
@Controller('api/v1/collector')
@Public()
@UseGuards(CollectorGuard)
export class CollectorController {
  constructor(private readonly svc: CollectorService) {}

  @Post('heartbeat')
  @HttpCode(200)
  heartbeat(@Body() d: HeartbeatDto) {
    return this.svc.heartbeat(d.worker, d.version, d.profiles);
  }

  @Post('lease')
  @HttpCode(200)
  lease(@Body() d: LeaseDto) {
    return this.svc.lease(d.worker, d.kinds, d.max ?? 5);
  }

  @Post('jobs/:id/done')
  @HttpCode(200)
  done(@Param('id') id: string, @Body() d: DoneDto) {
    return this.svc.done(d.worker, id, d.result);
  }

  @Post('jobs/:id/fail')
  @HttpCode(200)
  fail(@Param('id') id: string, @Body() d: FailDto) {
    return this.svc.fail(
      d.worker,
      id,
      d.error,
      d.retry ?? true,
      d.needsLogin ?? false,
    );
  }
}

/** 현장 원가 경고 (원가 열람 권한) */
@Controller('api/v1/budget')
export class BudgetController {
  constructor(private readonly budget: BudgetService) {}

  @Get()
  @Menu('exp', 'READ')
  overview(@CurrentUser() u: AuthUser) {
    return this.budget.overview(u);
  }

  @Get(':projectId')
  @Menu('exp', 'READ')
  get(@CurrentUser() u: AuthUser, @Param('projectId') projectId: string) {
    return this.budget.get(u, projectId);
  }
}

/** 주간 공사 보고 (메뉴 proj) */
@Controller('api/v1/projects/:pid/weeks')
export class WeekReportController {
  constructor(private readonly weeks: WeekReportService) {}

  @Get()
  @Menu('proj', 'READ')
  list(@Param('pid') pid: string) {
    return this.weeks.list(pid);
  }

  @Post()
  @Menu('proj', 'WRITE')
  create(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Body() d: CreateWeekReportDto,
  ) {
    return this.weeks.create(u, pid, d.week);
  }

  @Patch(':id')
  @Menu('proj', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
    @Body() d: UpdateWeekReportDto,
  ) {
    return this.weeks.update(u, pid, id, d);
  }

  @Post(':id/rebuild')
  @Menu('proj', 'WRITE')
  rebuild(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
  ) {
    return this.weeks.rebuild(u, pid, id);
  }

  @Post(':id/publish')
  @Menu('proj', 'WRITE')
  publish(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
    @Body() d: PublishWeekReportDto,
  ) {
    return this.weeks.publish(u, pid, id, d.on);
  }

  @Delete(':id')
  @Menu('proj', 'WRITE')
  @HttpCode(204)
  remove(
    @CurrentUser() u: AuthUser,
    @Param('pid') pid: string,
    @Param('id') id: string,
  ) {
    return this.weeks.remove(u, pid, id);
  }
}

/** 손님 만족도 조사 (메뉴 as) */
@Controller('api/v1/surveys')
export class SurveyController {
  constructor(private readonly surveys: SurveyService) {}

  @Get()
  @Menu('as', 'READ')
  list() {
    return this.surveys.list();
  }

  @Get('missing')
  @Menu('as', 'READ')
  missing() {
    return this.surveys.missing();
  }

  @Post()
  @Menu('as', 'WRITE')
  open(@CurrentUser() u: AuthUser, @Body() d: OpenSurveyDto) {
    return this.surveys.open(u, d.projectId);
  }

  @Post(':id/follow')
  @Menu('as', 'WRITE')
  @HttpCode(200)
  follow(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: FollowSurveyDto,
  ) {
    return this.surveys.follow(u, id, d.note);
  }

  @Delete(':id')
  @Menu('as', 'WRITE')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.surveys.remove(u, id);
  }
}
