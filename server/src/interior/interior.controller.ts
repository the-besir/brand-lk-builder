import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import {
  ConvertLeadDto,
  CreateLeadDto,
  CreateLogDto,
  UpdateLeadDto,
  UpdateLogDto,
  UpdateProjectDto,
} from './interior.dto';
import { LeadsService } from './leads.service';
import { ProjectsService } from './projects.service';

/** 문의 · 상담 (메뉴 lead). 손님 상담 창의 상담 기록 · 일정 · 계약 전환도 여기 */
@Controller('api/v1/leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  @Menu('lead', 'READ')
  list(@Query('status') status?: string, @Query('q') q?: string) {
    return this.leads.list({ status, search: q });
  }

  /** 담당자 고르기용 계정 목록 */
  @Get('managers')
  @Menu('lead', 'READ')
  managers() {
    return this.leads.managers();
  }

  @Get(':id')
  @Menu('lead', 'READ')
  get(@Param('id') id: string) {
    return this.leads.get(id);
  }

  @Post()
  @Menu('lead', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateLeadDto) {
    return this.leads.create(u, d);
  }

  @Patch(':id')
  @Menu('lead', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateLeadDto,
  ) {
    return this.leads.update(u, id, d);
  }

  @Delete(':id')
  @Menu('lead', 'WRITE')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.leads.remove(u, id);
  }

  @Post(':id/logs')
  @Menu('lead', 'WRITE')
  addLog(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: CreateLogDto,
  ) {
    return this.leads.addLog(u, id, d);
  }

  @Patch(':id/logs/:logId')
  @Menu('lead', 'WRITE')
  updateLog(
    @Param('id') id: string,
    @Param('logId') logId: string,
    @Body() d: UpdateLogDto,
  ) {
    return this.leads.updateLog(id, logId, d);
  }

  @Delete(':id/logs/:logId')
  @Menu('lead', 'WRITE')
  @HttpCode(204)
  removeLog(@Param('id') id: string, @Param('logId') logId: string) {
    return this.leads.removeLog(id, logId);
  }

  /** 계약 전환은 현장을 만드는 일이라 현장 관리 쓰기 권한도 본다(서비스 안이 아니라 메뉴 규칙 하나만 붙일 수 있어 proj 기준) */
  @Post(':id/convert')
  @Menu('proj', 'WRITE')
  convert(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ConvertLeadDto,
  ) {
    return this.leads.convert(u, id, d);
  }
}

/** 현장 관리 (메뉴 proj) */
@Controller('api/v1/projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @Menu('proj', 'READ')
  list(@Query('status') status?: string, @Query('q') q?: string) {
    return this.projects.list({ status, search: q });
  }

  @Get(':id')
  @Menu('proj', 'READ')
  get(@Param('id') id: string) {
    return this.projects.get(id);
  }

  @Patch(':id')
  @Menu('proj', 'WRITE')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateProjectDto,
  ) {
    return this.projects.update(u, id, d);
  }
}
