import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { ApprovalStatus, Prisma } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsObject,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { Approver, CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import { ApprovalsService } from './approvals.service';

class EditApprovalDto {
  @IsOptional() @IsString() @Length(1, 200) title?: string;
  @IsOptional() @IsObject() payload?: Record<string, unknown>;
  @IsOptional() @IsDateString() executeAt?: string;
}

class ApproveManyDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  ids!: string[];
}

class RejectDto {
  @IsOptional() @IsString() @Length(0, 500) reason?: string;
}

@Controller('api/v1/approvals')
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  @Menu('approvals', 'READ')
  list(@Query('status') status?: ApprovalStatus) {
    return this.approvals.list(status);
  }

  @Get(':id')
  @Menu('approvals', 'READ')
  get(@Param('id') id: string) {
    return this.approvals.get(id);
  }

  @Patch(':id')
  @Menu('approvals', 'WRITE')
  edit(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() d: EditApprovalDto,
  ) {
    return this.approvals.edit(actor, id, {
      title: d.title,
      payload: d.payload as Prisma.InputJsonValue | undefined,
      executeAt: d.executeAt ? new Date(d.executeAt) : undefined,
    });
  }

  @Post('approve-many')
  @Approver()
  approveMany(@CurrentUser() actor: AuthUser, @Body() d: ApproveManyDto) {
    return this.approvals.approveMany(actor, d.ids);
  }

  @Post(':id/approve')
  @Approver()
  approve(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.approvals.approve(actor, id);
  }

  @Post(':id/reject')
  @Approver()
  reject(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() d: RejectDto,
  ) {
    return this.approvals.reject(actor, id, d.reason);
  }
}
