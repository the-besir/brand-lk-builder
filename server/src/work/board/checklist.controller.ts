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
import { CurrentUser, Menu } from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import { mustAccess } from './board-lib';
import {
  CheckCreateDto,
  CheckPatchDto,
  CheckReorderDto,
  CheckSortDto,
  ChecklistQueryDto,
  DoneDto,
  FromStoreDto,
  IdsDto,
  OfficeCheckPatchDto,
  ProjectOnlyDto,
  TemplateCreateDto,
  TemplatePatchDto,
  TemplateSetDto,
} from './board.dto';
import { ChecklistService } from './checklist.service';

/** 현장 체크리스트 (메뉴 proj). 고정 주소(templates · sort · reorder · from-* · to-store)를 :id 보다 먼저 둔다 */
@Controller('api/v1/board/checklist')
export class ChecklistController {
  constructor(private readonly cl: ChecklistService) {}

  /** projectId 가 있으면 그 현장 하나, 없으면 모든 현장 묶음 */
  @Get()
  @Menu('proj', 'READ')
  list(@CurrentUser() u: AuthUser, @Query() q: ChecklistQueryDto) {
    return q.projectId ? this.cl.listOne(u, q.projectId) : this.cl.listAll(u);
  }

  @Post()
  @Menu('proj', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CheckCreateDto) {
    return this.cl.create(u, d);
  }

  @Put('sort')
  @Menu('proj', 'WRITE')
  sort(@CurrentUser() u: AuthUser, @Body() d: CheckSortDto) {
    return this.cl.setSort(u, d.projectId, d.mode);
  }

  @Post('reorder')
  @Menu('proj', 'WRITE')
  reorder(@CurrentUser() u: AuthUser, @Body() d: CheckReorderDto) {
    return this.cl.reorder(u, d.projectId, d.ids);
  }

  @Post('from-store')
  @Menu('proj', 'WRITE')
  fromStore(@CurrentUser() u: AuthUser, @Body() d: FromStoreDto) {
    return this.cl.fromStore(u, d.projectId, d.templateIds);
  }

  @Post('from-schedule')
  @Menu('proj', 'WRITE')
  fromSchedule(@CurrentUser() u: AuthUser, @Body() d: ProjectOnlyDto) {
    return this.cl.fromSchedule(u, d.projectId);
  }

  @Post('to-store')
  @Menu('proj', 'WRITE')
  toStore(@CurrentUser() u: AuthUser, @Body() d: IdsDto) {
    return this.cl.toStore(u, d.ids);
  }

  /* ── 창고 ── */

  @Get('templates')
  @Menu('proj', 'READ')
  templates() {
    return this.cl.templates();
  }

  @Post('templates')
  @Menu('proj', 'WRITE')
  addTemplate(@CurrentUser() u: AuthUser, @Body() d: TemplateCreateDto) {
    return this.cl.addTemplate(u, d);
  }

  @Post('templates/remove')
  @Menu('proj', 'WRITE')
  removeTemplates(@CurrentUser() u: AuthUser, @Body() d: IdsDto) {
    return this.cl.removeTemplates(u, d.ids);
  }

  @Post('templates/set')
  @Menu('proj', 'WRITE')
  setTemplates(@CurrentUser() u: AuthUser, @Body() d: TemplateSetDto) {
    return this.cl.setTemplates(u, d.ids, d.setName);
  }

  @Patch('templates/:id')
  @Menu('proj', 'WRITE')
  patchTemplate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: TemplatePatchDto,
  ) {
    return this.cl.patchTemplate(u, id, d);
  }

  /* ── 항목 하나 ── */

  @Patch(':id')
  @Menu('proj', 'WRITE')
  patch(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CheckPatchDto,
  ) {
    return this.cl.patch(u, id, d);
  }

  @Delete(':id')
  @Menu('proj', 'WRITE')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.cl.remove(u, id);
  }
}

/** 사무실 할 일 화면에서 현장 체크리스트 항목 고치기. 메뉴 office 나 proj 쓰기 권한 중 하나면 된다 */
@Controller('api/v1/office/checks')
export class OfficeChecksController {
  constructor(private readonly cl: ChecklistService) {}

  @Patch(':id')
  patch(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: OfficeCheckPatchDto,
  ) {
    mustAccess(u, ['office', 'proj'], 'WRITE');
    return this.cl.officePatch(u, id, d);
  }

  /** 홈 화면 체크 버튼: { done } (없으면 완료) */
  @Post(':id/done')
  done(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DoneDto,
  ) {
    mustAccess(u, ['office', 'proj'], 'WRITE');
    return this.cl.officePatch(u, id, { done: d.done ?? true });
  }

  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    mustAccess(u, ['office', 'proj'], 'WRITE');
    return this.cl.remove(u, id);
  }
}
