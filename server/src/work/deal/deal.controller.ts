import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { SHARE_PICK_KEYS, type SharePickKey } from '@the-besir/shared';
import { CurrentUser, Menu, Public } from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import { HomeClientItemDto, HomeWarehouseDto } from '../home/home.dto';
import { DealFinishService } from './deal-finish.service';
import { DealMiscService } from './deal-misc.service';
import { DealMoneyService } from './deal-money.service';
import { DealOrderService } from './deal-order.service';
import { DealQuoteService } from './deal-quote.service';
import { DealShareService } from './deal-share.service';
import {
  ContractTermsDto,
  CopyConfigDto,
  FinishCopyDto,
  FinishExtraDto,
  FinishGroupActionDto,
  FinishGroupsDto,
  FinishPickDto,
  FromEstimateDto,
  HideDto,
  IdsDto,
  InquiryFormDto,
  LinePatchDto,
  MoneyAmountDto,
  MoneyMemoDto,
  MoneyPlanDto,
  MoneyToggleDto,
  OrderLinesDto,
  PastQueryDto,
  QuoteCreateDto,
  QuoteLabelDto,
  QuoteStateDto,
  RoundPatchDto,
  ShareCommentDto,
  ShareExtraDto,
  ShareNoticeDto,
  SharePicksDto,
  ShareQuoteNoteDto,
  ShareQuotePinDto,
  StandardSaveDto,
  TradeQueryDto,
} from './deal.dto';

/**
 * 프로젝트 > 거래 탭 (견적 · 계약 금액 · 마감재 · 발주). :id 는 현장(Project) id.
 * 회사 공통 주소(config · copy · standard · trades · warehouse)는 :id 주소와 마디 수가 달라 겹치지 않는다.
 */
@Controller('api/v1/deal')
export class DealController {
  constructor(
    private readonly quotes: DealQuoteService,
    private readonly money: DealMoneyService,
    private readonly finish: DealFinishService,
    private readonly orders: DealOrderService,
  ) {}

  /* ── 회사 공통 ── */

  @Get('config')
  config() {
    return this.orders.config();
  }

  @Put('copy/:kind')
  @Menu('proj', 'WRITE')
  copy(
    @CurrentUser() u: AuthUser,
    @Param('kind') kind: string,
    @Body() d: CopyConfigDto,
  ) {
    if (kind !== 'order' && kind !== 'pay')
      throw new NotFoundException('없는 문구 설정이에요.');
    return this.orders.setCopy(u, kind, d);
  }

  @Get('trades')
  trades() {
    return this.orders.trades();
  }

  @Get('standard')
  @Menu('proj', 'READ')
  standard() {
    return this.finish.standard();
  }

  @Put('standard')
  @Menu('proj', 'WRITE')
  setStandard(@CurrentUser() u: AuthUser, @Body() d: StandardSaveDto) {
    return this.finish.setStandard(u, d.groups);
  }

  @Put('warehouse-sort')
  @Menu('proj', 'WRITE')
  warehouseSort(@CurrentUser() u: AuthUser, @Body() d: IdsDto) {
    return this.orders.sortPacks(u, d.ids);
  }

  @Put('warehouse/:pack')
  @Menu('proj', 'WRITE')
  warehouse(
    @CurrentUser() u: AuthUser,
    @Param('pack') pack: string,
    @Body() d: HomeWarehouseDto,
  ) {
    return this.orders.savePack(u, pack, d);
  }

  /* ── 견적 (메뉴 studio) ── */

  @Get(':id/quotes')
  @Menu('studio', 'READ')
  quoteList(@Param('id') id: string) {
    return this.quotes.quotes(id);
  }

  @Post(':id/quotes')
  @Menu('studio', 'WRITE')
  quoteCreate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: QuoteCreateDto,
  ) {
    return this.quotes.create(u, id, d.copyFrom);
  }

  @Get(':id/quotes/past')
  @Menu('studio', 'READ')
  quotePast(@Param('id') id: string, @Query() q: PastQueryDto) {
    return this.quotes.past(id, q.q);
  }

  @Patch(':id/quotes/:qid/state')
  @Menu('studio', 'WRITE')
  quoteState(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('qid') qid: string,
    @Body() d: QuoteStateDto,
  ) {
    return this.quotes.setState(u, id, qid, d);
  }

  @Patch(':id/quotes/:qid/label')
  @Menu('studio', 'WRITE')
  quoteLabel(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('qid') qid: string,
    @Body() d: QuoteLabelDto,
  ) {
    return this.quotes.setLabel(u, id, qid, d.label);
  }

  @Get(':id/guide')
  @Menu('studio', 'READ')
  guide(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.quotes.guide(u, id);
  }

  /* ── 계약 금액 · 수금 ── */

  @Get(':id/money')
  @Menu('proj', 'READ')
  money_(@Param('id') id: string) {
    return this.money.get(id);
  }

  @Put(':id/money/amount')
  @Menu('proj', 'WRITE')
  amount(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: MoneyAmountDto,
  ) {
    return this.money.amount(u, id, d);
  }

  @Post(':id/money/toggle/:mid')
  @Menu('proj', 'WRITE')
  toggle(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('mid') mid: string,
    @Body() d: MoneyToggleDto,
  ) {
    return this.money.toggle(u, id, mid, d.left);
  }

  @Put(':id/money/sort')
  @Menu('proj', 'WRITE')
  moneySort(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: IdsDto,
  ) {
    return this.money.sort(u, id, d.ids);
  }

  @Put(':id/money/plan/:mid')
  @Menu('proj', 'WRITE')
  plan(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('mid') mid: string,
    @Body() d: MoneyPlanDto,
  ) {
    return this.money.plan(u, id, mid, d);
  }

  @Post(':id/money/memos')
  @Menu('proj', 'WRITE')
  memo(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: MoneyMemoDto,
  ) {
    return this.money.memo(u, id, d.text, d.id);
  }

  @Delete(':id/money/memos/:mid')
  @Menu('proj', 'WRITE')
  removeMemo(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('mid') mid: string,
  ) {
    return this.money.removeMemo(u, id, mid);
  }

  @Put(':id/money/changes/:cid')
  @Menu('proj', 'WRITE')
  hideChange(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('cid') cid: string,
    @Body() d: HideDto,
  ) {
    return this.money.hideChange(u, id, cid, d.hidden);
  }

  /* ── 마감재 ── */

  @Get(':id/finish')
  @Menu('proj', 'READ')
  finishGroups(@Param('id') id: string) {
    return this.finish.groups(id);
  }

  @Put(':id/finish/groups')
  @Menu('proj', 'WRITE')
  setFinishGroups(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: FinishGroupsDto,
  ) {
    return this.finish.setGroups(u, id, d.groups);
  }

  @Post(':id/finish/from-estimate')
  @Menu('proj', 'WRITE')
  fromEstimate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: FromEstimateDto,
  ) {
    return this.finish.fromEstimate(u, id, d);
  }

  @Post(':id/finish/standard')
  @Menu('proj', 'WRITE')
  applyStandard(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: IdsDto,
  ) {
    return this.finish.applyStandard(u, id, d.ids);
  }

  @Post(':id/finish/standard/save')
  @Menu('proj', 'WRITE')
  saveStandard(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.finish.saveStandard(u, id);
  }

  @Post(':id/finish/copy')
  @Menu('proj', 'WRITE')
  finishCopy(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: FinishCopyDto,
  ) {
    return this.finish.copy(u, id, d);
  }

  @Post(':id/finish/pick')
  @Menu('proj', 'WRITE')
  finishPick(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: FinishPickDto,
  ) {
    return this.finish.pick(u, id, d);
  }

  /* ── 발주 ── */

  @Get(':id/orders')
  @Menu('proj', 'READ')
  orderList(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.orders.list(u, id);
  }

  @Post(':id/orders/collect')
  @Menu('proj', 'WRITE')
  async collect(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.orders.collect(u, id);
    return this.orders.list(u, id);
  }

  @Put(':id/orders/sort')
  @Menu('proj', 'WRITE')
  orderSort(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: IdsDto,
  ) {
    return this.orders.sortTrades(u, id, d.ids);
  }

  @Post(':id/orders/lines')
  @Menu('proj', 'WRITE')
  addLines(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: OrderLinesDto,
  ) {
    return this.orders.addLines(u, id, d);
  }

  @Delete(':id/orders/trade')
  @Menu('proj', 'WRITE')
  clearTrade(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Query() q: TradeQueryDto,
  ) {
    return this.orders.clearTrade(u, id, q.trade);
  }

  @Patch(':id/orders/:rid')
  @Menu('proj', 'WRITE')
  patchRound(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('rid') rid: string,
    @Body() d: RoundPatchDto,
  ) {
    return this.orders.patchRound(u, id, rid, d);
  }

  @Patch(':id/orders/:rid/line')
  @Menu('proj', 'WRITE')
  patchLine(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('rid') rid: string,
    @Body() d: LinePatchDto,
  ) {
    return this.orders.patchLine(u, id, rid, d);
  }
}

const pickKind = (k: string): SharePickKey => {
  if (!(SHARE_PICK_KEYS as string[]).includes(k))
    throw new NotFoundException('없는 묶음이에요.');
  return k as SharePickKey;
};

/**
 * projects/:id 아래 새 주소: 계약 조항 · 마감재 묶음 작업 · 덧붙는 값 · 고객 페이지 꾸미기 (메뉴 proj).
 * 기존 ProjectsController(interior)와 주소 · 메서드가 겹치지 않는다
 */
@Controller('api/v1/projects')
export class DealProjectsController {
  constructor(
    private readonly finish: DealFinishService,
    private readonly share: DealShareService,
    private readonly misc: DealMiscService,
  ) {}

  @Put(':id/contract/terms')
  @Menu('proj', 'WRITE')
  terms(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ContractTermsDto,
  ) {
    return this.misc.setTerms(u, id, d);
  }

  @Post(':id/finishes/group')
  @Menu('proj', 'WRITE')
  finishGroup(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: FinishGroupActionDto,
  ) {
    return this.finish.groupAction(u, id, d);
  }

  @Patch(':id/finishes/:fid/extra')
  @Menu('proj', 'WRITE')
  finishExtra(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('fid') fid: string,
    @Body() d: FinishExtraDto,
  ) {
    return this.finish.setExtra(u, id, fid, d);
  }

  /* ── 고객 페이지 꾸미기 ── */

  @Get(':id/share/extra')
  @Menu('proj', 'READ')
  extra(@Param('id') id: string) {
    return this.share.extra(id);
  }

  @Put(':id/share/extra')
  @Menu('proj', 'WRITE')
  setExtra(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ShareExtraDto,
  ) {
    return this.share.setExtra(u, id, d);
  }

  @Post(':id/share/quotes')
  @Menu('proj', 'WRITE')
  pinQuote(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ShareQuotePinDto,
  ) {
    return this.share.pinQuote(u, id, d.estimateId);
  }

  @Patch(':id/share/quotes/:qid')
  @Menu('proj', 'WRITE')
  quoteNote(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('qid') qid: string,
    @Body() d: ShareQuoteNoteDto,
  ) {
    return this.share.quoteNote(u, id, qid, d.on);
  }

  @Delete(':id/share/quotes/:qid')
  @Menu('proj', 'WRITE')
  unpinQuote(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('qid') qid: string,
  ) {
    return this.share.unpinQuote(u, id, qid);
  }

  @Put(':id/share/picks')
  @Menu('proj', 'WRITE')
  setPicks(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SharePicksDto,
  ) {
    return this.share.setPicks(u, id, pickKind(d.kind), d.ids, d.on);
  }

  @Get(':id/share/picks/:kind')
  @Menu('proj', 'READ')
  picks(@Param('id') id: string, @Param('kind') kind: string) {
    return this.share.picks(id, pickKind(kind));
  }

  @Get(':id/share/comments')
  @Menu('proj', 'READ')
  comments(@Param('id') id: string) {
    return this.share.comments(id);
  }

  @Post(':id/share/comments')
  @Menu('proj', 'WRITE')
  comment(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ShareCommentDto,
  ) {
    return this.share.staffComment(u, id, d);
  }

  @Post(':id/share/comments/seen')
  @Menu('proj', 'READ')
  seen(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.share.seen(u, id);
  }

  @Delete(':id/share/comments/:cid')
  @Menu('proj', 'WRITE')
  removeComment(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('cid') cid: string,
  ) {
    return this.share.removeComment(u, id, cid);
  }
}

/** 고객 페이지 손님 쓰기 (로그인 없음, 토큰으로). 받는 수를 현장마다 제한한다 */
@Controller('api/v1/share')
export class DealShareController {
  constructor(private readonly share: DealShareService) {}

  @Public()
  @Post(':token/comments')
  @HttpCode(200)
  comment(@Param('token') token: string, @Body() d: ShareCommentDto) {
    return this.share.customerComment(token, d);
  }

  @Public()
  @Post(':token/items')
  @HttpCode(200)
  item(@Param('token') token: string, @Body() d: HomeClientItemDto) {
    return this.share.customerItem(token, d);
  }

  @Public()
  @Post(':token/notice')
  @HttpCode(200)
  notice(@Param('token') token: string, @Body() d: ShareNoticeDto) {
    return this.share.notice(token, d.on);
  }
}

/** 공개 문의 폼 설정 (보기는 로그인 없이: portal /inquiry 가 읽는다) · 문의 통계 (메뉴 chan) */
@Controller('api/v1/inquiry')
export class DealInquiryController {
  constructor(private readonly misc: DealMiscService) {}

  @Public()
  @Get('form')
  form() {
    return this.misc.form();
  }

  @Put('form')
  @Menu('chan', 'WRITE')
  setForm(@CurrentUser() u: AuthUser, @Body() d: InquiryFormDto) {
    return this.misc.setForm(u, d);
  }

  @Get('stats')
  @Menu('chan', 'READ')
  stats() {
    return this.misc.stats();
  }
}
