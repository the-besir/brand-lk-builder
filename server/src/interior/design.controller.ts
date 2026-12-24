import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser, Menu, Public } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import {
  BakeProgressDto,
  BakeUploadDto,
  CreateDesignDto,
  DesignFromPlanDto,
  DesignLandDto,
  DesignRenderDto,
  DesignPanoDto,
  DesignShotDto,
  DesignToEstimateDto,
  SaveDesignDto,
} from './design.dto';
import { DesignAiService } from './design-ai.service';
import { DesignService } from './design.service';

/** 3D 상담 스튜디오 (메뉴 studio). 손님 상담 창 '3D 렌더링' 탭과 /studio/design/:id 편집 화면 */
@Controller('api/v1/designs')
export class DesignController {
  constructor(
    private readonly designs: DesignService,
    private readonly ai: DesignAiService,
  ) {}

  @Get()
  @Menu('studio', 'READ')
  list(@Query('leadId') leadId?: string) {
    return this.designs.list(leadId);
  }

  @Get('materials')
  @Menu('studio', 'READ')
  materials() {
    return this.designs.materials();
  }

  /** AI 렌더링 · 평면도 읽기 키와 오늘 남은 횟수, 수집기 상태 */
  @Get('ai/status')
  @Menu('studio', 'READ')
  aiStatus() {
    return this.ai.status();
  }

  /** 진행 중 · 끝난 AI 일 (손님 또는 시안) */
  @Get('ai/tasks')
  @Menu('studio', 'READ')
  aiTasks(
    @Query('leadId') leadId?: string,
    @Query('designId') designId?: string,
  ) {
    return this.ai.tasks({ leadId, designId });
  }

  /** 네이버 부동산 단지 검색 · 평형별 평면도 (맥미니 수집기에 맡김) */
  @Post('land')
  @HttpCode(200)
  @Menu('studio', 'WRITE')
  land(@CurrentUser() u: AuthUser, @Body() d: DesignLandDto) {
    return this.ai.landSearch(u, d);
  }

  @Get('land/:jobId')
  @Menu('studio', 'READ')
  landJob(@Param('jobId') jobId: string) {
    return this.ai.landJob(jobId);
  }

  /** 평면도 그림 → Claude 가 방 배치로 읽어 새 시안 */
  @Post('from-plan')
  @HttpCode(200)
  @Menu('studio', 'WRITE')
  fromPlan(@CurrentUser() u: AuthUser, @Body() d: DesignFromPlanDto) {
    return this.ai.fromPlan(u, d);
  }

  @Get(':id')
  @Menu('studio', 'READ')
  get(@Param('id') id: string) {
    return this.designs.get(id);
  }

  @Get(':id/lines')
  @Menu('studio', 'READ')
  lines(@Param('id') id: string) {
    return this.designs.lines(id);
  }

  @Post()
  @Menu('studio', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: CreateDesignDto) {
    return this.designs.create(u, d);
  }

  @Put(':id')
  @Menu('studio', 'WRITE')
  save(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SaveDesignDto,
  ) {
    return this.designs.save(u, id, d);
  }

  @Delete(':id')
  @Menu('studio', 'WRITE')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.designs.remove(u, id);
  }

  @Post(':id/shots')
  @Menu('studio', 'WRITE')
  addShot(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DesignShotDto,
  ) {
    return this.designs.addShot(u, id, d);
  }

  /** 방 하나의 360° 실사 (3D 화면이 구워서 올린다) */
  @Post(':id/panos')
  @Menu('studio', 'WRITE')
  putPano(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DesignPanoDto,
  ) {
    return this.designs.putPano(u, id, d);
  }

  @Delete(':id/shots/:shotId')
  @Menu('studio', 'WRITE')
  removeShot(@Param('id') id: string, @Param('shotId') shotId: string) {
    return this.designs.removeShot(id, shotId);
  }

  /** 3D 캡처 → AI 렌더링 (끝나면 캡처 칸에 'AI' 로) */
  @Post(':id/render')
  @HttpCode(200)
  @Menu('studio', 'WRITE')
  render(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DesignRenderDto,
  ) {
    return this.ai.render(u, id, d);
  }

  @Post(':id/estimate')
  @Menu('studio', 'WRITE')
  toEstimate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: DesignToEstimateDto,
  ) {
    return this.designs.toEstimate(u, id, d);
  }
}

/**
 * 맥미니 굽기 페이지(admin /bake) 전용. 로그인 대신 design.pano 작업마다 만든 열쇠(?key=)로,
 * 그 작업이 진행 중일 때만 시안을 읽고 360° 그림을 올린다.
 */
@Controller('api/v1/bake')
@Public()
export class BakeController {
  constructor(private readonly designs: DesignService) {}

  @Get(':jobId')
  read(@Param('jobId') jobId: string, @Query('key') key: string) {
    return this.designs.bakeRead(jobId, key);
  }

  @Post(':jobId/progress')
  @HttpCode(200)
  progress(
    @Param('jobId') jobId: string,
    @Query('key') key: string,
    @Body() d: BakeProgressDto,
  ) {
    return this.designs.bakeProgress(jobId, key, d.room, d.pct);
  }

  @Post(':jobId/upload')
  @HttpCode(200)
  upload(
    @Param('jobId') jobId: string,
    @Query('key') key: string,
    @Body() d: BakeUploadDto,
  ) {
    return this.designs.bakeUpload(jobId, key, d.size);
  }

  @Post(':jobId/pano')
  @HttpCode(200)
  pano(
    @Param('jobId') jobId: string,
    @Query('key') key: string,
    @Body() d: DesignPanoDto,
  ) {
    return this.designs.bakePano(jobId, key, d);
  }
}
