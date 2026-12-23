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
import { CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import {
  CreateDesignDto,
  DesignShotDto,
  DesignToEstimateDto,
  SaveDesignDto,
} from './design.dto';
import { DesignService } from './design.service';

/** 3D 상담 스튜디오 (메뉴 studio). 손님 상담 창 '3D 렌더링' 탭과 /studio/design/:id 편집 화면 */
@Controller('api/v1/designs')
export class DesignController {
  constructor(private readonly designs: DesignService) {}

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

  @Delete(':id/shots/:shotId')
  @Menu('studio', 'WRITE')
  removeShot(@Param('id') id: string, @Param('shotId') shotId: string) {
    return this.designs.removeShot(id, shotId);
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
