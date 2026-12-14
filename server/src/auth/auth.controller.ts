import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AnyUser, CurrentUser, Public } from './auth.decorators';
import { ChangePasswordDto, PasswordLoginDto, RefreshDto } from './auth.dto';
import { AuthService } from './auth.service';
import type { AuthUser } from './auth.types';

const device = (req: Request) => req.headers['user-agent'];

@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() b: PasswordLoginDto, @Req() req: Request) {
    return this.auth.loginWithPassword(
      b.email,
      b.password,
      req.ip,
      device(req),
    );
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() b: RefreshDto, @Req() req: Request) {
    return this.auth.refresh(b.refreshToken, req.ip, device(req));
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Body() b: RefreshDto) {
    return this.auth.logout(b.refreshToken);
  }

  @AnyUser()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user);
  }

  @Post('password')
  @HttpCode(204)
  changePassword(@CurrentUser() user: AuthUser, @Body() b: ChangePasswordDto) {
    return this.auth.changePassword(user, b.current, b.next);
  }
}
