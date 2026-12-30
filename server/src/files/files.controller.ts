import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import { DocUploadDto, DriveUploadDto, SnsUploadDto, UploadDto, UploadFailedDto } from './files.dto';
import { FilesService } from './files.service';

/** 파일 올리기: 현장 사진(현장 관리 권한) · 지출 첨부(발주 · 지출 권한) · 마감재 사진(마감재 권한) */
@Controller('api/v1/files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  /** 브라우저가 저장소에 바로 올리다 실패하면 알려 온다 → 서버 기록에 남김 (그 올리기는 서버를 거치지 않아 원래는 흔적이 없다) */
  @Post(':id/failed')
  failed(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() d: UploadFailedDto) {
    return this.files.uploadFailed(actor, id, d.status, d.body ?? '');
  }

  @Get('status')
  @Menu('proj', 'READ')
  status() {
    return this.files.status();
  }

  @Post('upload')
  @Menu('proj', 'WRITE')
  upload(@CurrentUser() actor: AuthUser, @Body() d: UploadDto) {
    return this.files.upload(actor, d);
  }

  /** 영수증 · 세금계산서 등 지출 첨부 (사진 · PDF) */
  @Post('upload/expense')
  @Menu('exp', 'WRITE')
  uploadExpense(@CurrentUser() actor: AuthUser, @Body() d: DocUploadDto) {
    return this.files.upload(actor, d, 'expense');
  }

  /** 현장 드라이브 (사진 · PDF · 도면 · 한글 · 엑셀 등) */
  @Post('upload/doc')
  @Menu('proj', 'WRITE')
  uploadDocFile(@CurrentUser() actor: AuthUser, @Body() d: DriveUploadDto) {
    return this.files.upload(actor, d, 'doc');
  }

  /** A/S 사진 (접수 · 처리 전 · 처리 후) */
  @Post('upload/as')
  @Menu('as', 'WRITE')
  uploadAs(@CurrentUser() actor: AuthUser, @Body() d: UploadDto) {
    return this.files.upload(actor, d, 'as');
  }

  /** 마감재 라이브러리 사진 */
  @Post('upload/material')
  @Menu('mat', 'WRITE')
  uploadMaterial(@CurrentUser() actor: AuthUser, @Body() d: UploadDto) {
    return this.files.upload(actor, d, 'material');
  }

  /** 인스타 · 스레드 게시물 사진 · 영상 (게시물을 만들 때 서버가 압축한다) */
  @Post('upload/sns')
  @Menu('insta', 'WRITE')
  uploadSns(@CurrentUser() actor: AuthUser, @Body() d: SnsUploadDto) {
    return this.files.upload(actor, d, 'sns');
  }

  /** 3D 상담 스튜디오 캡처 */
  @Post('upload/design')
  @Menu('studio', 'WRITE')
  uploadDesign(@CurrentUser() actor: AuthUser, @Body() d: UploadDto) {
    return this.files.upload(actor, d, 'design');
  }
}
