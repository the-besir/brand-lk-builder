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
} from '@nestjs/common';
import { CurrentUser, Menu, Public } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import {
  AskAddDto,
  AskPatchDto,
  AskReadDto,
  AsExtraDto,
  AsExtrasDto,
  AsNoteDto,
  ConsultLogDto,
  LaborCopyDto,
  LaborPutDto,
  LaborQueryDto,
  QrConfirmDto,
  QrSetDto,
  QuoteDto,
  StampDto,
  TodoDto,
} from './consult.dto';
import { ConsultAskService } from './consult-ask.service';
import { ConsultService } from './consult.service';
import { LaborService } from './labor.service';

/**
 * 프로젝트 > 상담 · 출근부 · 출퇴근 QR, A/S 추가 항목 (메뉴 proj · as).
 * projx/as/... 는 두 마디라 ProjxController 의 :id 와 겹치지 않는다.
 */
@Controller('api/v1/projx')
export class ConsultController {
  constructor(
    private readonly consult: ConsultService,
    private readonly labor: LaborService,
    private readonly asks: ConsultAskService,
  ) {}

  /* ── 요청 체크: 캡처를 읽어 손님 질문 · 요청을 체크리스트로 ── */

  @Get(':id/asks')
  @Menu('proj', 'READ')
  askList(@Param('id') id: string) {
    return this.asks.list(id);
  }

  /** 캡처 읽기 (저장하지 않고 후보만) */
  @Post(':id/asks/read')
  @Menu('proj', 'WRITE')
  askRead(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: AskReadDto,
  ) {
    return this.asks.read(u, id, d.fileIds);
  }

  @Post(':id/asks')
  @Menu('proj', 'WRITE')
  askAdd(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: AskAddDto,
  ) {
    return this.asks.add(u, id, d);
  }

  @Patch(':id/asks/:aid')
  @Menu('proj', 'WRITE')
  askPatch(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('aid') aid: string,
    @Body() d: AskPatchDto,
  ) {
    return this.asks.update(u, id, aid, d);
  }

  @Delete(':id/asks/:aid')
  @Menu('proj', 'WRITE')
  askRemove(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('aid') aid: string,
  ) {
    return this.asks.remove(u, id, aid);
  }

  /* ── 상담 ── */

  @Get(':id/consult')
  @Menu('proj', 'READ')
  get(@Param('id') id: string) {
    return this.consult.get(id);
  }

  @Post(':id/consult/logs')
  @Menu('proj', 'WRITE')
  addLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ConsultLogDto,
  ) {
    return this.consult.addLog(u, id, d);
  }

  @Patch(':id/consult/logs/:lid')
  @Menu('proj', 'WRITE')
  editLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('lid') lid: string,
    @Body() d: ConsultLogDto,
  ) {
    return this.consult.editLog(u, id, lid, d);
  }

  @Delete(':id/consult/logs/:lid')
  @Menu('proj', 'WRITE')
  removeLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('lid') lid: string,
  ) {
    return this.consult.removeLog(u, id, lid);
  }

  @Post(':id/consult/logs/:lid/summary')
  @Menu('proj', 'WRITE')
  summary(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('lid') lid: string,
  ) {
    return this.consult.summarize(u, id, lid);
  }

  @Post(':id/consult/pending')
  @Menu('proj', 'WRITE')
  addTodo(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: TodoDto,
  ) {
    return this.consult.addTodo(u, id, d);
  }

  @Post(':id/consult/pending/:tid/calendar')
  @Menu('proj', 'WRITE')
  toCalendar(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('tid') tid: string,
  ) {
    return this.consult.todoToCalendar(u, id, tid);
  }

  @Patch(':id/consult/pending/:tid')
  @Menu('proj', 'WRITE')
  editTodo(
    @Param('id') id: string,
    @Param('tid') tid: string,
    @Body() d: TodoDto,
  ) {
    return this.consult.editTodo(id, tid, d);
  }

  @Delete(':id/consult/pending/:tid')
  @Menu('proj', 'WRITE')
  removeTodo(@Param('id') id: string, @Param('tid') tid: string) {
    return this.consult.removeTodo(id, tid);
  }

  @Put(':id/consult/quote')
  @Menu('proj', 'WRITE')
  quote(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: QuoteDto,
  ) {
    return this.consult.setQuote(u, id, d);
  }

  /* ── 출근부 ── */

  @Get(':id/labor')
  @Menu('proj', 'READ')
  laborGet(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Query() q: LaborQueryDto,
  ) {
    return this.labor.labor(u, id, q.month);
  }

  @Put(':id/labor')
  @Menu('proj', 'WRITE')
  laborPut(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: LaborPutDto,
  ) {
    return this.labor.putLabor(u, id, d);
  }

  @Post(':id/labor/copy')
  @Menu('proj', 'WRITE')
  laborCopy(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: LaborCopyDto,
  ) {
    return this.labor.copyPrev(u, id, d.date);
  }

  /* ── 출퇴근 QR ── */

  @Get(':id/qr')
  @Menu('proj', 'READ')
  qr(@Param('id') id: string) {
    return this.labor.qr(id);
  }

  @Put(':id/qr')
  @Menu('proj', 'WRITE')
  setQr(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: QrSetDto,
  ) {
    return this.labor.setQr(u, id, d);
  }

  @Post(':id/qr/confirm')
  @Menu('proj', 'WRITE')
  confirm(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: QrConfirmDto,
  ) {
    return this.labor.confirm(u, id, d.rows);
  }

  /* ── A/S 추가 항목 ── */

  @Post('as/extras')
  @Menu('as', 'READ')
  asExtras(@Body() d: AsExtrasDto) {
    return this.labor.asExtras(d.ids);
  }

  @Put('as/:tid/extra')
  @Menu('as', 'WRITE')
  asExtra(
    @CurrentUser() u: AuthUser,
    @Param('tid') tid: string,
    @Body() d: AsExtraDto,
  ) {
    return this.labor.setAsExtra(u, tid, d);
  }

  @Post('as/:tid/notes')
  @Menu('as', 'WRITE')
  asNote(
    @CurrentUser() u: AuthUser,
    @Param('tid') tid: string,
    @Body() d: AsNoteDto,
  ) {
    return this.labor.addAsNote(u, tid, d.text);
  }
}

/** 작업자 출퇴근 (landing /w/:token, 로그인 없음) */
@Controller('api/v1/site-qr')
export class SiteQrController {
  constructor(private readonly labor: LaborService) {}

  @Get(':token')
  @Public()
  get(@Param('token') token: string) {
    return this.labor.publicQr(token);
  }

  @Post(':token')
  @Public()
  stamp(@Param('token') token: string, @Body() d: StampDto) {
    return this.labor.stamp(token, d);
  }
}
