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
import { CurrentUser } from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import { mustAccess } from './board-lib';
import {
  ColorsDto,
  CopyDto,
  CopyInfoQueryDto,
  NoticeDto,
  OverviewQueryDto,
  PrefsDto,
  TaskItemsDto,
  TaskPatchDto,
  TradesDto,
} from './board.dto';
import { BoardService } from './board.service';

/** 현장 일정은 메뉴 sched(현장 일정) 와 proj(프로젝트 안 달력) 두 곳에서 쓴다. 둘 중 하나만 있어도 된다 */
const MENUS = ['sched', 'proj'];

/**
 * 현장 일정판. 데코레이터 없이 두면 회사 콘솔 사용자만 들어오고(가드 기본값), 메뉴 권한은 mustAccess 로 본다.
 * board/meta · board/prefs 는 사무실 화면도 조용히 부르므로 권한 없이 연다(설정 · 이름 목록뿐).
 */
@Controller('api/v1/board')
export class BoardController {
  constructor(private readonly board: BoardService) {}

  @Get('meta')
  meta(@CurrentUser() u: AuthUser) {
    return this.board.meta(u);
  }

  @Put('prefs')
  prefs(@CurrentUser() u: AuthUser, @Body() d: PrefsDto) {
    return this.board.savePrefs(u, d.data);
  }

  @Get('overview')
  overview(@CurrentUser() u: AuthUser, @Query() q: OverviewQueryDto) {
    mustAccess(u, MENUS, 'READ');
    return this.board.overview(u, q);
  }

  @Put('trades')
  trades(@CurrentUser() u: AuthUser, @Body() d: TradesDto) {
    mustAccess(u, MENUS, 'WRITE');
    return this.board.saveTrades(u, d);
  }

  @Put('colors')
  colors(@CurrentUser() u: AuthUser, @Body() d: ColorsDto) {
    mustAccess(u, MENUS, 'WRITE');
    return this.board.saveColors(u, d);
  }

  @Put('copy')
  copy(@CurrentUser() u: AuthUser, @Body() d: CopyDto) {
    mustAccess(u, MENUS, 'WRITE');
    return this.board.saveCopy(u, d);
  }

  @Get('copy-info')
  copyInfo(@CurrentUser() u: AuthUser, @Query() q: CopyInfoQueryDto) {
    mustAccess(u, MENUS, 'READ');
    return this.board.copyInfo(q.ids);
  }

  @Put('notice')
  notice(@CurrentUser() u: AuthUser, @Body() d: NoticeDto) {
    mustAccess(u, MENUS, 'WRITE');
    return this.board.saveNotice(u, d);
  }

  /* ── 현장 하나 ── */

  @Get('projects/:id')
  project(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    mustAccess(u, MENUS, 'READ');
    return this.board.project(id, u);
  }

  /** 일정 넣기: { items: [...] } */
  @Post('projects/:id/tasks')
  addTasks(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: TaskItemsDto,
  ) {
    mustAccess(u, MENUS, 'WRITE');
    return this.board.addTasks(u, id, d.items);
  }

  /** 여러 일정 한 번에 고치기: { items: [{ id, ... }] } */
  @Patch('projects/:id/tasks')
  patchTasks(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: TaskItemsDto,
  ) {
    mustAccess(u, MENUS, 'WRITE');
    return this.board.patchTasks(u, id, d.items);
  }

  @Patch('projects/:id/tasks/:tid')
  patchTask(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('tid') tid: string,
    @Body() d: TaskPatchDto,
  ) {
    mustAccess(u, MENUS, 'WRITE');
    return this.board.patchTask(u, id, tid, d);
  }

  @Delete('projects/:id/tasks/:tid')
  removeTask(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('tid') tid: string,
  ) {
    mustAccess(u, MENUS, 'WRITE');
    return this.board.removeTask(u, id, tid);
  }
}
