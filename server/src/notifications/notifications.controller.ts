import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { IsArray, IsOptional, IsString } from 'class-validator';
import { AnyUser, CurrentUser } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from './notifications.service';

class ReadDto {
  @IsOptional() @IsArray() @IsString({ each: true }) ids?: string[];
}

@Controller('api/v1/notifications')
@AnyUser()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.list(user.id);
  }

  @Post('read')
  @HttpCode(204)
  read(@CurrentUser() user: AuthUser, @Body() body: ReadDto) {
    return this.notifications.markRead(user.id, body.ids);
  }
}
