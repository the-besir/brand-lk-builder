import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';
import { CUSTOMER_NOTICE_KEYS, MSG_KIND_KEYS } from '@the-besir/shared';

export class DraftQueryDto {
  @IsIn(MSG_KIND_KEYS, { message: '문자 종류가 맞지 않아요.' }) kind!: string;
  @IsUUID('all', { message: '대상을 찾지 못했어요.' }) ref!: string;
}

export class SendMessageDto {
  @IsIn(MSG_KIND_KEYS, { message: '문자 종류가 맞지 않아요.' }) kind!: string;
  @IsUUID('all', { message: '대상을 찾지 못했어요.' }) ref!: string;
  @IsString()
  @Length(1, 1000, { message: '문자는 1,000자까지예요.' })
  text!: string;
  /** 다른 번호로 보낼 때만. 비우면 저장된 번호 */
  @IsOptional()
  @IsString()
  @Matches(/^[\d\s+-]{9,16}$/, { message: '받는 번호를 다시 확인해 주세요.' })
  to?: string;
  @IsOptional() @Length(0, 30) toName?: string;
  /** 직접 보내고 기록만 */
  @IsOptional() @IsBoolean() manual?: boolean;
}

/** 현장 손님 자동 안내 설정 */
export class NoticeSettingsDto {
  @IsOptional() @IsBoolean() notifyOn?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsIn(CUSTOMER_NOTICE_KEYS, { each: true })
  notifyKinds?: string[];
}
