import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';
import { MSG_KIND_KEYS } from '@the-besir/shared';

export class DraftQueryDto {
  @IsIn(MSG_KIND_KEYS, { message: '안내 종류가 맞지 않아요.' }) kind!: string;
  @IsUUID('all', { message: '대상을 찾지 못했어요.' }) ref!: string;
}

export class SendMessageDto {
  @IsIn(MSG_KIND_KEYS, { message: '안내 종류가 맞지 않아요.' }) kind!: string;
  @IsUUID('all', { message: '대상을 찾지 못했어요.' }) ref!: string;
  /** 문자 문구. 알림톡으로 갈 때는 서버가 템플릿 문구로 바꾼다 */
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

export class OfficeMsgsQueryDto {
  @Matches(/^\d{4}-\d{2}$/, { message: '달을 다시 골라 주세요.' })
  month!: string;
}

export class MsgKindDto {
  @IsBoolean() on!: boolean;
}
