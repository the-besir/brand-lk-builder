import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import {
  PxAsDto,
  PxCopyDto,
  PxLabelsDto,
  PxPinDto,
  PxQuickDto,
  PxSaveDto,
  PxTabsDto,
} from './projx.dto';
import { ProjxService } from './projx.service';

/** 프로젝트 화면 (메뉴 proj). 고정 주소(trash · pins · config · quick)를 :id 보다 먼저 둔다 */
@Controller('api/v1/projx')
export class ProjxController {
  constructor(private readonly px: ProjxService) {}

  @Get()
  @Menu('proj', 'READ')
  list() {
    return this.px.list();
  }

  @Post()
  @Menu('proj', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: PxSaveDto) {
    return this.px.create(u, d);
  }

  @Post('quick')
  @Menu('proj', 'WRITE')
  quick(@CurrentUser() u: AuthUser, @Body() d: PxQuickDto) {
    return this.px.quick(u, d);
  }

  /* ── 휴지통 ── */

  @Get('trash')
  @Menu('proj', 'READ')
  trash() {
    return this.px.trash();
  }

  @Delete('trash')
  @Menu('proj', 'WRITE')
  emptyTrash(@CurrentUser() u: AuthUser) {
    return this.px.emptyTrash(u);
  }

  /* ── 고정 ── */

  @Get('pins')
  @Menu('proj', 'READ')
  pins(@CurrentUser() u: AuthUser) {
    return this.px.pins(u);
  }

  /* ── 회사 설정 ── */

  @Get('config')
  @Menu('proj', 'READ')
  config() {
    return this.px.config();
  }

  @Put('config/labels')
  @Menu('proj', 'WRITE')
  labels(@CurrentUser() u: AuthUser, @Body() d: PxLabelsDto) {
    return this.px.setLabels(u, d.labels);
  }

  @Put('config/tabs')
  @Menu('proj', 'WRITE')
  tabs(@CurrentUser() u: AuthUser, @Body() d: PxTabsDto) {
    return this.px.setTabs(u, d);
  }

  @Put('config/copy')
  @Menu('proj', 'WRITE')
  copy(@CurrentUser() u: AuthUser, @Body() d: PxCopyDto) {
    return this.px.setCopy(u, d);
  }

  @Put('config/as')
  @Menu('proj', 'WRITE')
  asMonths(@CurrentUser() u: AuthUser, @Body() d: PxAsDto) {
    return this.px.setAs(u, d.months);
  }

  /* ── 현장 하나 ── */

  @Get(':id')
  @Menu('proj', 'READ')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.px.get(u, id);
  }

  @Patch(':id')
  @Menu('proj', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: PxSaveDto,
  ) {
    return this.px.update(u, id, d);
  }

  @Delete(':id')
  @Menu('proj', 'WRITE')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.px.remove(u, id);
  }

  @Post(':id/restore')
  @Menu('proj', 'WRITE')
  restore(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.px.restore(u, id);
  }

  @Delete(':id/purge')
  @Menu('proj', 'WRITE')
  purge(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.px.purge(u, id);
  }

  @Put(':id/pin')
  @Menu('proj', 'READ')
  pin(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: PxPinDto,
  ) {
    return this.px.pin(u, id, d.on);
  }

  @Get(':id/money')
  @Menu('proj', 'READ')
  money(@Param('id') id: string) {
    return this.px.money(id);
  }
}
