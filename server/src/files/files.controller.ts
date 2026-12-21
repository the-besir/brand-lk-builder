import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import { UploadDto } from './files.dto';
import { FilesService } from './files.service';

/** 사진 올리기 (지금은 현장 사진만 써서 현장 관리 권한으로 막는다) */
@Controller('api/v1/files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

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
}
