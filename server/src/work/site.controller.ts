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
import { CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import { DriveService } from './drive.service';
import {
  DriveAddDto,
  DriveCopyDto,
  DriveEditDto,
  DriveFoldersDto,
  DriveIdsDto,
  MemoQueryDto,
  MemoSaveDto,
  SiteLogSaveDto,
  ToDriveDto,
} from './site.dto';
import { SiteService } from './site.service';

/**
 * 프로젝트 > 현장 · 드라이브 탭 (메뉴 proj).
 * ProjxController 의 GET :id 보다 먼저 등록해야 projx/memos 가 :id 로 잡히지 않는다(work.module 순서).
 */
@Controller('api/v1/projx')
export class SiteController {
  constructor(
    private readonly site: SiteService,
    private readonly drive: DriveService,
  ) {}

  /* ── 메모 ── */

  @Get('memos')
  @Menu('proj', 'READ')
  memos(@Query() q: MemoQueryDto) {
    return this.site.memos(q);
  }

  @Post('memos')
  @Menu('proj', 'WRITE')
  addMemo(@CurrentUser() u: AuthUser, @Body() d: MemoSaveDto) {
    return this.site.addMemo(u, d);
  }

  @Patch('memos/:mid')
  @Menu('proj', 'WRITE')
  editMemo(
    @CurrentUser() u: AuthUser,
    @Param('mid') mid: string,
    @Body() d: MemoSaveDto,
  ) {
    return this.site.editMemo(u, mid, d);
  }

  @Delete('memos/:mid')
  @Menu('proj', 'WRITE')
  removeMemo(@CurrentUser() u: AuthUser, @Param('mid') mid: string) {
    return this.site.removeMemo(u, mid);
  }

  /* ── 현장일지 · 사진 ── */

  @Get(':id/site')
  @Menu('proj', 'READ')
  siteData(@Param('id') id: string) {
    return this.site.site(id);
  }

  @Post(':id/site/logs')
  @Menu('proj', 'WRITE')
  addLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SiteLogSaveDto,
  ) {
    return this.site.addLog(u, id, d);
  }

  @Patch(':id/site/logs/:lid')
  @Menu('proj', 'WRITE')
  editLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('lid') lid: string,
    @Body() d: SiteLogSaveDto,
  ) {
    return this.site.editLog(u, id, lid, d);
  }

  @Delete(':id/site/logs/:lid')
  @Menu('proj', 'WRITE')
  removeLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('lid') lid: string,
  ) {
    return this.site.removeLog(u, id, lid);
  }

  @Post(':id/site/to-drive')
  @Menu('proj', 'WRITE')
  toDrive(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ToDriveDto,
  ) {
    return this.site.toDrive(u, id, d);
  }

  @Get(':id/photos')
  @Menu('proj', 'READ')
  photos(@Param('id') id: string) {
    return this.site.photos(id);
  }

  /* ── 드라이브 ── */

  @Get(':id/drive')
  @Menu('proj', 'READ')
  driveGet(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.drive.get(u, id);
  }

  @Post(':id/drive')
  @Menu('proj', 'WRITE')
  driveAdd(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DriveAddDto,
  ) {
    return this.drive.add(u, id, d);
  }

  @Post(':id/drive/copy')
  @Menu('proj', 'WRITE')
  driveCopy(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DriveCopyDto,
  ) {
    return this.drive.copy(u, id, d);
  }

  @Post(':id/drive/trash')
  @Menu('proj', 'WRITE')
  driveTrash(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DriveIdsDto,
  ) {
    return this.drive.trash(u, id, d.ids);
  }

  @Delete(':id/drive/trash')
  @Menu('proj', 'WRITE')
  driveEmpty(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.drive.emptyTrash(u, id);
  }

  @Put(':id/drive/folders')
  @Menu('proj', 'WRITE')
  driveFolders(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DriveFoldersDto,
  ) {
    return this.drive.setFolders(u, id, d);
  }

  @Post(':id/drive/:did/restore')
  @Menu('proj', 'WRITE')
  driveRestore(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('did') did: string,
  ) {
    return this.drive.restore(u, id, did);
  }

  @Patch(':id/drive/:did')
  @Menu('proj', 'WRITE')
  driveEdit(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('did') did: string,
    @Body() d: DriveEditDto,
  ) {
    return this.drive.edit(u, id, did, d);
  }

  @Delete(':id/drive/:did')
  @Menu('proj', 'WRITE')
  drivePurge(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Param('did') did: string,
  ) {
    return this.drive.purge(u, id, did);
  }
}
