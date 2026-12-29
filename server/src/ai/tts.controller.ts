import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
} from '@nestjs/common';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsString,
  MaxLength,
} from 'class-validator';
import { AnyUser, CurrentUser } from '../auth/auth.decorators';
import { CONSOLE_KINDS, type AuthUser } from '../auth/auth.types';
import { TtsService } from './tts.service';

export class TtsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(400, { each: true })
  texts!: string[];
}

const consoleOnly = (u: AuthUser) => {
  if (!CONSOLE_KINDS.includes(u.kind))
    throw new ForbiddenException('회사 콘솔 계정만 쓸 수 있어요.');
};

/** 읽어주기 목소리 (AI 비서 대답 · 홈 AI 요약). 응답 whole 은 WAV base64. 콘솔 사용자 누구나 */
@Controller('api/v1/tts')
export class TtsController {
  constructor(private readonly tts: TtsService) {}

  @Post()
  @HttpCode(200)
  @AnyUser()
  async speak(@CurrentUser() u: AuthUser, @Body() dto: TtsDto) {
    consoleOnly(u);
    return { whole: await this.tts.speak(dto.texts) };
  }

  /** 이번 달 무료 범위 사용량 */
  @Get('usage')
  @AnyUser()
  usage(@CurrentUser() u: AuthUser) {
    consoleOnly(u);
    return this.tts.usage();
  }
}
