import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { readDocBody } from '../../ai/doc-input';
import { CurrentUser, Menu } from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import { SpendIncomeService } from './spend-income.service';
import { SpendReportService } from './spend-report.service';
import {
  SettleNoteDto,
  SettlePlanDto,
  SpendAliasDto,
  SpendBulkDto,
  SpendCardsDto,
  SpendFilesDto,
  SpendImportDto,
  SpendIncomeCatsDto,
  SpendIncomeDto,
  SpendOptsDto,
  SpendPaidDto,
  SpendProjectDto,
  SpendRecurringDto,
  SpendRoundToggleDto,
  SpendSaveDto,
  SpendSplitDto,
  SpendTradesDto,
} from './spend.dto';
import { SpendReceiptService } from './spend-receipt.service';
import { SpendService } from './spend.service';

type Q = Record<string, string | undefined>;

/**
 * 지출 관리 화면 (메뉴 exp). 현장 지출은 지출 메뉴를 볼 수 있으면 누구나 적으므로 READ 로 열고,
 * 사무실 지출 · 결제 확인 · 설정 같은 나머지 권한은 서비스에서 본다.
 * 수입 · 정산 · 손익은 SpendReportController, 고정 주소는 :id 보다 먼저 둔다.
 */
@Controller('api/v1/spend')
export class SpendReportController {
  constructor(
    private readonly reports: SpendReportService,
    private readonly incomes: SpendIncomeService,
  ) {}

  /* ── 현장 정산 · 손익 ── */

  @Get('settle')
  @Menu('exp', 'READ')
  settle(@CurrentUser() u: AuthUser, @Query() q: Q) {
    return this.reports.settle(u, q);
  }

  @Get('settle/:projectId')
  @Menu('exp', 'READ')
  site(
    @CurrentUser() u: AuthUser,
    @Param('projectId') id: string,
    @Query() q: Q,
  ) {
    return this.reports.site(u, id, q);
  }

  @Put('settle/:projectId/plan')
  @Menu('exp', 'READ')
  plan(
    @CurrentUser() u: AuthUser,
    @Param('projectId') id: string,
    @Body() d: SettlePlanDto,
  ) {
    return this.reports.setPlan(u, id, d);
  }

  @Put('settle/:projectId/note')
  @Menu('exp', 'READ')
  note(
    @CurrentUser() u: AuthUser,
    @Param('projectId') id: string,
    @Body() d: SettleNoteDto,
  ) {
    return this.reports.setNote(u, id, d);
  }

  @Get('ledger')
  @Menu('exp', 'READ')
  ledger(@CurrentUser() u: AuthUser, @Query() q: Q) {
    return this.reports.ledger(u, q);
  }

  /* ── 수입 ── */

  @Get('incomes')
  @Menu('exp', 'READ')
  incomeList(@CurrentUser() u: AuthUser, @Query() q: Q) {
    return this.incomes.list(u, q);
  }

  @Post('incomes')
  @Menu('exp', 'READ')
  incomeAdd(@CurrentUser() u: AuthUser, @Body() d: SpendIncomeDto) {
    return this.incomes.add(u, d);
  }

  @Post('incomes/round/:roundId/toggle')
  @Menu('exp', 'READ')
  roundToggle(
    @CurrentUser() u: AuthUser,
    @Param('roundId') id: string,
    @Body() d: SpendRoundToggleDto,
  ) {
    return this.incomes.toggleRound(u, id, d);
  }

  @Post('incomes/:id/toggle')
  @Menu('exp', 'READ')
  incomeToggle(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.incomes.toggle(u, id);
  }

  @Patch('incomes/:id')
  @Menu('exp', 'READ')
  incomeUpdate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SpendIncomeDto,
  ) {
    return this.incomes.update(u, id, d);
  }

  @Delete('incomes/:id')
  @Menu('exp', 'READ')
  incomeRemove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.incomes.remove(u, id);
  }

  @Put('income-cats')
  @Menu('exp', 'READ')
  incomeCats(@CurrentUser() u: AuthUser, @Body() d: SpendIncomeCatsDto) {
    return this.incomes.setCats(u, d);
  }
}

@Controller('api/v1/spend')
export class SpendController {
  constructor(
    private readonly spend: SpendService,
    private readonly receipts: SpendReceiptService,
  ) {}

  /* ── 고정 주소 ── */

  @Get('boot')
  @Menu('exp', 'READ')
  boot(@CurrentUser() u: AuthUser) {
    return this.spend.boot(u);
  }

  @Get('list')
  @Menu('exp', 'READ')
  list(@CurrentUser() u: AuthUser, @Query() q: Q) {
    return this.spend.list(u, q);
  }

  @Get('due')
  @Menu('exp', 'READ')
  due(@CurrentUser() u: AuthUser, @Query() q: Q) {
    return this.spend.due(u, q);
  }

  @Get('attendance')
  @Menu('exp', 'READ')
  attendance(@CurrentUser() u: AuthUser, @Query() q: Q) {
    return this.spend.attendance(u, q);
  }

  @Get('recurring')
  @Menu('exp', 'READ')
  recurring(@CurrentUser() u: AuthUser) {
    return this.spend.recurring(u);
  }

  @Post('recurring')
  @Menu('exp', 'READ')
  addRecurring(@CurrentUser() u: AuthUser, @Body() d: SpendRecurringDto) {
    return this.spend.addRecurring(u, d);
  }

  @Patch('recurring/:id')
  @Menu('exp', 'READ')
  patchRecurring(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SpendRecurringDto,
  ) {
    return this.spend.patchRecurring(u, id, d);
  }

  @Delete('recurring/:id')
  @Menu('exp', 'READ')
  removeRecurring(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.spend.removeRecurring(u, id);
  }

  @Get('prices')
  @Menu('exp', 'READ')
  prices(@CurrentUser() u: AuthUser) {
    return this.spend.prices(u);
  }

  @Put('prices/alias')
  @Menu('exp', 'READ')
  alias(@CurrentUser() u: AuthUser, @Body() d: SpendAliasDto) {
    return this.spend.setAlias(u, d);
  }

  @Put('trades')
  @Menu('exp', 'READ')
  trades(@CurrentUser() u: AuthUser, @Body() d: SpendTradesDto) {
    return this.spend.setTrades(u, d);
  }

  @Put('cards')
  @Menu('exp', 'READ')
  cards(@CurrentUser() u: AuthUser, @Body() d: SpendCardsDto) {
    return this.spend.setCards(u, d);
  }

  @Put('opts')
  @Menu('exp', 'READ')
  opts(@CurrentUser() u: AuthUser, @Body() d: SpendOptsDto) {
    return this.spend.setOpts(u, d);
  }

  @Post('project')
  @Menu('exp', 'READ')
  project(@CurrentUser() u: AuthUser, @Body() d: SpendProjectDto) {
    return this.spend.project(u, d);
  }

  /** 영수증 읽기: 본문은 사진 · PDF 바이트(application/octet-stream), 파일 이름은 ?name= */
  @Post('receipt/read')
  @Menu('exp', 'READ')
  async receipt(
    @CurrentUser() u: AuthUser,
    @Req() req: Request,
    @Query('name') name?: string,
  ) {
    return this.receipts.read(
      u,
      await readDocBody(req),
      (name ?? '').slice(0, 200),
    );
  }

  @Post('bulk')
  @Menu('exp', 'READ')
  bulk(@CurrentUser() u: AuthUser, @Body() d: SpendBulkDto) {
    return this.spend.bulk(u, d);
  }

  @Post('paid')
  @Menu('exp', 'READ')
  paid(@CurrentUser() u: AuthUser, @Body() d: SpendPaidDto) {
    return this.spend.paid(u, d);
  }

  @Post('import')
  @Menu('exp', 'READ')
  import(@CurrentUser() u: AuthUser, @Body() d: SpendImportDto) {
    return this.spend.import(u, d);
  }

  /* ── 지출 한 줄 ── */

  @Post()
  @Menu('exp', 'READ')
  create(@CurrentUser() u: AuthUser, @Body() d: SpendSaveDto) {
    return this.spend.create(u, d);
  }

  @Get(':id')
  @Menu('exp', 'READ')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.spend.get(u, id);
  }

  @Patch(':id')
  @Menu('exp', 'READ')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SpendSaveDto,
  ) {
    return this.spend.update(u, id, d);
  }

  @Delete(':id')
  @Menu('exp', 'READ')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.spend.remove(u, id);
  }

  @Post(':id/files')
  @Menu('exp', 'READ')
  addFiles(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SpendFilesDto,
  ) {
    return this.spend.addFiles(u, id, d);
  }

  @Delete(':id/files/:fid')
  @Menu('exp', 'READ')
  removeFile(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('fid') fid: string,
  ) {
    return this.spend.removeFile(u, id, fid);
  }

  @Post(':id/invoice')
  @Menu('exp', 'READ')
  invoice(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.spend.invoice(u, id);
  }

  @Post(':id/split')
  @Menu('exp', 'READ')
  split(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SpendSplitDto,
  ) {
    return this.spend.split(u, id, d);
  }
}
