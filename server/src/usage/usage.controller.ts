import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import { MessageUsageService } from './message-usage.service';
import { UsageService, type UsageUnit } from './usage.service';

class RenderPriceDto {
  @IsOptional() @IsNumber() @Min(0) @Max(10) gemini?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10) openai?: number;
}

class UsagePricesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => RenderPriceDto)
  render?: RenderPriceDto;
  /** null 이면 구독료 모름 */
  @IsOptional() @IsNumber() @Min(0) @Max(100000) planUsd?: number | null;
  @IsOptional() @IsNumber() @Min(100) @Max(10000) krwPerUsd?: number;
}

const toUnit = (unit?: string): UsageUnit =>
  unit === 'month' || unit === 'year' ? unit : 'day';

class MsgPricesDto {
  @IsOptional() @IsNumber() @Min(0) @Max(1000) ata?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) sms?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) lms?: number;
}

/** AI 사용량. 관리자(OPERATOR) 전용 메뉴라 대표 · 직원은 권한이 NONE 이 되어 막힌다 */
@Controller('api/v1/ai-usage')
export class UsageController {
  constructor(private readonly usage: UsageService) {}

  @Get()
  @Menu('aiuse', 'READ')
  summary(@Query('unit') unit?: string) {
    return this.usage.summary(toUnit(unit));
  }

  @Put('prices')
  @Menu('aiuse', 'WRITE')
  setPrices(@Body() dto: UsagePricesDto, @CurrentUser() me: AuthUser) {
    return this.usage.setPrices(dto, me.id);
  }
}

/** 알림톡 · 문자 사용량. 관리자(OPERATOR) 전용 메뉴 */
@Controller('api/v1/message-usage')
export class MessageUsageController {
  constructor(private readonly usage: MessageUsageService) {}

  @Get()
  @Menu('msguse', 'READ')
  summary(@Query('unit') unit?: string) {
    return this.usage.summary(toUnit(unit));
  }

  @Put('prices')
  @Menu('msguse', 'WRITE')
  setPrices(@Body() dto: MsgPricesDto, @CurrentUser() me: AuthUser) {
    return this.usage.setPrices(dto, me.id);
  }
}
