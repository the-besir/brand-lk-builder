import {
  BadRequestException,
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
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AnyUser, CurrentUser, Menu } from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import { MemoQueryDto, MemoSaveDto } from '../site.dto';
import { AlertPrefsService } from './alert-prefs.service';
import { COMPANY_FILE_MAX, CompanyDriveService } from './company-drive.service';
import { OfficeLeaveService } from './office-leave.service';
import { OfficeRecordsService } from './office-records.service';
import { OfficeRequestsService } from './office-requests.service';
import { OfficeService } from './office.service';
import {
  AlertPrefsDto,
  CalendarQueryDto,
  CompanyActionDto,
  CompanyUploadQueryDto,
  EventSaveDto,
  LeaveBasisDto,
  LeaveGrantDto,
  LeaveQueryDto,
  LogsQueryDto,
  MemoFolderDto,
  MemoFolderRemoveDto,
  SharedDto,
  StaffRequestDto,
  RequestDecisionDto,
  TodoSaveDto,
} from './office.dto';

/** 요청 본문(파일 바이트)을 그대로 읽는다. 본문 해석기가 건드리지 않는 application/octet-stream 용 */
function readBody(req: Request, max: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const parts: Buffer[] = [];
    let n = 0;
    req.on('data', (c: Buffer) => {
      n += c.length;
      if (n > max) {
        reject(new BadRequestException('파일 하나에 15MB까지 올릴 수 있어요.'));
        req.destroy();
        return;
      }
      parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

/**
 * 사무실 (메뉴 office): 공통 정보 · 달력 · 일정 · 할 일 · 연차 · 회사 메모 · 현장일지 관리 · 드라이브 · 직원 승인 요청.
 * 알림톡 · 문자(office/msgs)는 interior/messages.controller.ts 의 OfficeMsgsController.
 */
@Controller('api/v1/office')
export class OfficeController {
  constructor(
    private readonly office: OfficeService,
    private readonly leave: OfficeLeaveService,
    private readonly records: OfficeRecordsService,
    private readonly cdrive: CompanyDriveService,
    private readonly requests: OfficeRequestsService,
  ) {}

  @Get('base')
  @Menu('office', 'READ')
  base(@CurrentUser() u: AuthUser) {
    return this.office.base(u);
  }

  /* ── 달력 · 일정 ── */

  @Get('calendar')
  @Menu('office', 'READ')
  calendar(@CurrentUser() u: AuthUser, @Query() q: CalendarQueryDto) {
    return this.office.calendar(u, q.from.slice(0, 10), q.to.slice(0, 10));
  }

  @Post('events')
  @Menu('office', 'WRITE')
  addEvent(@CurrentUser() u: AuthUser, @Body() d: EventSaveDto) {
    return this.office.addEvent(u, d);
  }

  @Patch('events/:id')
  @Menu('office', 'WRITE')
  editEvent(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: EventSaveDto,
  ) {
    return this.office.editEvent(u, id, d);
  }

  @Delete('events/:id')
  @Menu('office', 'WRITE')
  removeEvent(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.office.removeEvent(u, id);
  }

  /* ── 할 일 (현장 체크리스트 고치기는 board/checklist.controller.ts) ── */

  @Get('todos')
  @Menu('office', 'READ')
  todos(@CurrentUser() u: AuthUser) {
    return this.office.todos(u);
  }

  @Post('todos')
  @Menu('office', 'WRITE')
  addTodo(@CurrentUser() u: AuthUser, @Body() d: TodoSaveDto) {
    return this.office.addTodo(u, d);
  }

  @Patch('todos/:id')
  @Menu('office', 'WRITE')
  editTodo(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: TodoSaveDto,
  ) {
    return this.office.editTodo(u, id, d);
  }

  @Delete('todos/:id')
  @Menu('office', 'WRITE')
  removeTodo(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.office.removeTodo(u, id);
  }

  /* ── 연차 ── */

  @Get('leave')
  @Menu('office', 'READ')
  leaveGet(@CurrentUser() u: AuthUser, @Query() q: LeaveQueryDto) {
    return this.leave.get(u, q.year);
  }

  @Put('leave/grants/:userId')
  @Menu('office', 'WRITE')
  leaveGrant(
    @CurrentUser() u: AuthUser,
    @Param('userId') userId: string,
    @Body() d: LeaveGrantDto,
  ) {
    return this.leave.setGrant(u, userId, d);
  }

  @Put('leave/basis')
  @Menu('office', 'WRITE')
  leaveBasis(@CurrentUser() u: AuthUser, @Body() d: LeaveBasisDto) {
    return this.leave.setBasis(u, d.basis);
  }

  /* ── 회사 메모 ── */

  @Get('memos')
  @Menu('office', 'READ')
  memos(@CurrentUser() u: AuthUser, @Query() q: MemoQueryDto) {
    return this.records.memos(u, q);
  }

  @Post('memos')
  @Menu('office', 'WRITE')
  addMemo(@CurrentUser() u: AuthUser, @Body() d: MemoSaveDto) {
    return this.records.addMemo(u, d);
  }

  @Patch('memos/:id')
  @Menu('office', 'WRITE')
  editMemo(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: MemoSaveDto,
  ) {
    return this.records.editMemo(u, id, d);
  }

  @Delete('memos/:id')
  @Menu('office', 'WRITE')
  removeMemo(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.records.removeMemo(u, id);
  }

  @Post('memo-folders')
  @Menu('office', 'WRITE')
  saveFolder(@CurrentUser() u: AuthUser, @Body() d: MemoFolderDto) {
    return this.records.saveFolder(u, d.name, d.from);
  }

  @Post('memo-folders/remove')
  @Menu('office', 'WRITE')
  removeFolder(@CurrentUser() u: AuthUser, @Body() d: MemoFolderRemoveDto) {
    return this.records.removeFolder(u, d.name);
  }

  /* ── 현장일지 관리 ── */

  @Get('logs/projects')
  @Menu('office', 'READ')
  logProjects() {
    return this.records.logProjects();
  }

  @Get('logs')
  @Menu('office', 'READ')
  logs(@Query() q: LogsQueryDto) {
    return this.records.logs(q.offset ?? 0, q.projectId);
  }

  @Put('logs/:id/shared')
  @Menu('office', 'WRITE')
  logShared(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SharedDto,
  ) {
    return this.records.setLogShared(u, id, d.shared);
  }

  /* ── 드라이브 ── */

  @Get('drive')
  @Menu('office', 'READ')
  drive(@CurrentUser() u: AuthUser) {
    return this.records.drive(u);
  }

  @Get('company-drive')
  @Menu('office', 'READ')
  companyDrive(@CurrentUser() u: AuthUser) {
    return this.cdrive.get(u);
  }

  @Post('company-drive')
  @Menu('office', 'WRITE')
  companyChange(@CurrentUser() u: AuthUser, @Body() d: CompanyActionDto) {
    return this.cdrive.change(u, d);
  }

  @Put('company-drive/file')
  @Menu('office', 'WRITE')
  async companyUpload(
    @CurrentUser() u: AuthUser,
    @Query() q: CompanyUploadQueryDto,
    @Req() req: Request,
  ) {
    const body = Buffer.isBuffer(req.body)
      ? req.body
      : await readBody(req, COMPANY_FILE_MAX);
    return this.cdrive.upload(u, q.folder, q.name, body);
  }

  @Get('company-drive/file/:id')
  @Menu('office', 'READ')
  async companyFile(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const f = await this.cdrive.read(u, id);
    res.setHeader('content-type', f.mime);
    res.setHeader(
      'content-disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    );
    res.send(f.body);
  }

  /* ── 직원 승인 요청 ── */

  @Get('requests')
  @Menu('office', 'READ')
  requestList(@CurrentUser() u: AuthUser) {
    return this.requests.list(u);
  }

  @Post('requests')
  @Menu('office', 'WRITE')
  requestAdd(@CurrentUser() u: AuthUser, @Body() d: StaffRequestDto) {
    return this.requests.add(u, d);
  }

  /** 대표 · 총괄이 직원 요청을 승인 · 반려 (승인함 메뉴를 뺀 뒤 여기서만) */
  @Post('requests/:id/decision')
  @Menu('office', 'WRITE')
  requestDecide(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: RequestDecisionDto,
  ) {
    return this.requests.decide(u, id, d);
  }
}

/** 알림 설정 · 알림 지우기 (로그인한 사람 누구나 자기 것만). 알림 목록 · 읽음은 notifications.controller.ts */
@Controller('api/v1/notifications')
@AnyUser()
export class AlertPrefsController {
  constructor(private readonly prefs: AlertPrefsService) {}

  @Get('preferences')
  get(@CurrentUser() u: AuthUser) {
    return this.prefs.get(u);
  }

  @Put('preferences')
  put(@CurrentUser() u: AuthUser, @Body() d: AlertPrefsDto) {
    return this.prefs.put(u, d);
  }

  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.prefs.remove(u, id);
  }
}
