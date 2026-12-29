import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AdminOnly,
  AnyUser,
  CurrentUser,
  Menu,
  Public,
} from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import {
  HomeCheckDto,
  HomeFeedbackDto,
  HomeGroupsDto,
  HomeItemsQueryDto,
  HomeLayoutDto,
  HomeMaterialsDto,
  HomeNoticeDto,
  HomeTaskAlarmDto,
  HomeSummaryDto,
  HomeWarehouseDto,
} from './home.dto';
import { HomeSummaryService } from './home-summary.service';
import {
  HomeAssetService,
  LOGO_MAX,
  LOGO_SHAPES,
  type LogoShape,
} from './home-asset.service';
import { readDocBody } from '../../ai/doc-input';
import { HomeWarehouseReadService } from './home-warehouse-read.service';
import { HomeNoticeService } from './home-notice.service';
import { HomeService } from './home.service';

const shapeOf = (s: string): LogoShape => {
  if (!(LOGO_SHAPES as readonly string[]).includes(s))
    throw new BadRequestException('로고 모양을 다시 골라 주세요.');
  return s as LogoShape;
};

/** 요청 본문 바이트를 그대로 읽는다 (application/octet-stream 은 본문 파서가 건드리지 않는다) */
async function readBody(req: Request, max: number): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > max)
      throw new BadRequestException(
        '2MB 이하 PNG, JPG, WebP 파일을 선택해 주세요.',
      );
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/** 홈 화면과 모든 화면 공통(공지 · 피드백 · 활동 현황), 회사 로고 · 발주 창고 */
@Controller('api/v1/home')
export class HomeController {
  constructor(
    private readonly home: HomeService,
    private readonly notices: HomeNoticeService,
    private readonly assets: HomeAssetService,
    private readonly warehouseRead: HomeWarehouseReadService,
    private readonly summary: HomeSummaryService,
  ) {}

  /* ── 오늘 · 활동 현황 ── */

  @Get('today')
  @Menu('dash', 'READ')
  today() {
    return this.home.today();
  }

  /** 홈 AI 요약: 오늘 것 ({ summary: null } 이면 없음) */
  @Get('summary')
  @Menu('dash', 'READ')
  getSummary(@CurrentUser() u: AuthUser) {
    // null 은 빈 응답이 되므로 감싸서 준다
    return this.summary.get(u).then((summary) => ({ summary }));
  }

  /** 홈 AI 요약 만들기 · 다시 요약 */
  @Post('summary')
  @Menu('dash', 'READ')
  makeSummary(@CurrentUser() u: AuthUser, @Body() d: HomeSummaryDto) {
    return this.summary.make(u, d.text);
  }

  @Get('pulse')
  @Menu('dash', 'READ')
  pulse() {
    return this.home.pulse();
  }

  /* ── 홈 구성 ── */

  @Get('layout')
  @AnyUser()
  layout(@CurrentUser() u: AuthUser) {
    return this.home.layout(u);
  }

  @Patch('layout')
  @AnyUser()
  saveLayout(@CurrentUser() u: AuthUser, @Body() d: HomeLayoutDto) {
    return this.home.saveLayout(u, d);
  }

  @Patch('groups')
  @Menu('proj', 'WRITE')
  saveGroups(@CurrentUser() u: AuthUser, @Body() d: HomeGroupsDto) {
    return this.home.saveGroups(u, d);
  }

  @Get('memos')
  @Menu('proj', 'READ')
  memos() {
    return this.home.memos();
  }

  /* ── 고객이 등록한 가전 · 가구 ── */

  @Get('items')
  @Menu('proj', 'READ')
  items(@Query() q: HomeItemsQueryDto) {
    return this.home.items(q);
  }

  @Patch('items/:id')
  @Menu('proj', 'WRITE')
  checkItem(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: HomeCheckDto,
  ) {
    return this.home.checkItem(u, id, d.checked);
  }

  /* ── 마감재 보기 설정 (id 는 현장) ── */

  @Get('materials/:id')
  @Menu('proj', 'READ')
  materials(@Param('id') id: string) {
    return this.home.materials(id);
  }

  @Patch('materials/:id')
  @Menu('proj', 'WRITE')
  saveMaterials(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: HomeMaterialsDto,
  ) {
    return this.home.saveMaterials(u, id, d);
  }

  /* ── 현장 일정 미리 알림 (id 는 공정) ── */

  @Get('task-alarm/:id')
  @Menu('proj', 'READ')
  taskAlarm(@Param('id') id: string) {
    return this.home.taskAlarm(id);
  }

  @Patch('task-alarm/:id')
  @Menu('proj', 'WRITE')
  saveTaskAlarm(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: HomeTaskAlarmDto,
  ) {
    return this.home.saveTaskAlarm(u, id, d);
  }

  /* ── 공지 ── */

  @Get('notice')
  @AnyUser()
  notice(@CurrentUser() u: AuthUser) {
    return this.notices.current(u);
  }

  @Post('notice/:id/dismiss')
  @AnyUser()
  dismiss(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.notices.dismiss(u, id);
  }

  @Get('notices')
  @AdminOnly()
  noticeList() {
    return this.notices.list();
  }

  @Post('notices')
  @AdminOnly()
  addNotice(@CurrentUser() u: AuthUser, @Body() d: HomeNoticeDto) {
    return this.notices.create(u, d);
  }

  @Patch('notices/:id')
  @AdminOnly()
  editNotice(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: HomeNoticeDto,
  ) {
    return this.notices.update(u, id, d);
  }

  @Delete('notices/:id')
  @AdminOnly()
  removeNotice(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.notices.remove(u, id);
  }

  /* ── 피드백 ── */

  @Get('feedback')
  @Menu('dash', 'READ')
  feedback(@CurrentUser() u: AuthUser) {
    return this.notices.feedback(u);
  }

  @Post('feedback')
  @Menu('dash', 'READ')
  addFeedback(@CurrentUser() u: AuthUser, @Body() d: HomeFeedbackDto) {
    return this.notices.addFeedback(u, d);
  }

  @Patch('feedback/:id')
  @Menu('dash', 'READ')
  like(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: HomeCheckDto,
  ) {
    return this.notices.like(u, id, d.checked);
  }

  /* ── 회사 로고 ── */

  @Get('logo')
  @Menu('settings', 'READ')
  logos() {
    return this.assets.logoShapes();
  }

  /** 로고 그림. 고객 페이지 · 문의 폼도 쓰므로 로그인 없이 */
  @Get('logo/:shape')
  @Public()
  async logo(@Param('shape') shape: string, @Res() res: Response) {
    const f = await this.assets.logoFile(shapeOf(shape));
    if (!f) throw new NotFoundException('등록한 로고가 없어요.');
    res.type(f.mime).set('Cache-Control', 'public, max-age=300').send(f.body);
  }

  @Put('logo/:shape')
  @Menu('settings', 'WRITE')
  async putLogo(
    @CurrentUser() u: AuthUser,
    @Param('shape') shape: string,
    @Req() req: Request,
  ) {
    const s = shapeOf(shape);
    return this.assets.putLogo(u, s, await readBody(req, LOGO_MAX));
  }

  @Delete('logo/:shape')
  @Menu('settings', 'WRITE')
  removeLogo(@CurrentUser() u: AuthUser, @Param('shape') shape: string) {
    return this.assets.removeLogo(u, shapeOf(shape));
  }

  /* ── 발주 창고 (고정 주소 example 을 :id 보다 먼저) ── */

  @Get('warehouse')
  @Menu('proj', 'READ')
  warehouse() {
    return this.assets.warehouse();
  }

  @Get('warehouse/example')
  @Menu('proj', 'READ')
  example() {
    return this.assets.example();
  }

  /** 사진 · PDF 에서 품목 읽기: 본문은 파일 바이트(application/octet-stream) */
  @Post('warehouse/read')
  @Menu('proj', 'READ')
  async readWarehouse(@CurrentUser() u: AuthUser, @Req() req: Request) {
    return this.warehouseRead.read(u, await readDocBody(req));
  }

  @Post('warehouse')
  @Menu('proj', 'WRITE')
  addPack(@CurrentUser() u: AuthUser, @Body() d: HomeWarehouseDto) {
    return this.assets.addPack(u, d);
  }

  @Put('warehouse/:id')
  @Menu('proj', 'WRITE')
  savePack(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: HomeWarehouseDto,
  ) {
    return this.assets.savePack(u, id, d);
  }

  @Delete('warehouse/:id')
  @Menu('proj', 'WRITE')
  removePack(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.assets.removePack(u, id);
  }
}
