import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { AdminOnly, CurrentUser } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import {
  CreateUserDto,
  PermissionsDto,
  ResetPasswordDto,
  UpdateUserDto,
} from './users.dto';
import { UsersService } from './users.service';

/** 계정·권한 관리. 권한을 바꾸는 일이라 메뉴 권한과 상관없이 대표·운영자만 쓴다 */
@Controller('api/v1/users')
@AdminOnly()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /** 콘솔 계정(운영자·대표·직원). 고객 계정은 고객 포털 단계에서 따로 다룬다 */
  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body() d: CreateUserDto) {
    return this.users.create(actor, d);
  }

  @Patch(':id')
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() d: UpdateUserDto,
  ) {
    return this.users.update(actor, id, d);
  }

  @Put(':id/permissions')
  permissions(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() d: PermissionsDto,
  ) {
    return this.users.setPermissions(actor, id, d.permissions);
  }

  @Post(':id/password')
  @HttpCode(204)
  resetPassword(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() d: ResetPasswordDto,
  ) {
    return this.users.resetPassword(actor, id, d.password);
  }
}
