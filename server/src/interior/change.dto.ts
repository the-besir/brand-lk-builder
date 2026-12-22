import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CHANGE_PAY_MODE, DUE_RULE } from '@the-besir/shared';

export class ChangeLineDto {
  @IsString()
  @Length(1, 100, { message: '항목 이름을 적어 주세요.' })
  name!: string;
  @IsOptional() @IsString() @Length(0, 100) spec?: string;
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01, { message: '수량을 적어 주세요.' })
  @Max(1_000_000)
  qty!: number;
  @IsString() @Length(1, 10) unit!: string;
  /** 감액은 음수 */
  @IsInt() @Min(-2_000_000_000) @Max(2_000_000_000) price!: number;
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) cost?: number;
}

export class SaveChangeDto {
  @IsString()
  @Length(1, 60, { message: '제목을 적어 주세요 (60자까지).' })
  title!: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 500)
  reason?: string | null;
  @IsArray()
  @ArrayMinSize(1, { message: '항목을 하나 이상 넣어 주세요.' })
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ChangeLineDto)
  items!: ChangeLineDto[];
  @IsOptional() @IsIn(Object.keys(CHANGE_PAY_MODE)) payMode?: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(Object.keys(DUE_RULE))
  dueRule?: string | null;
}

/** 담당자가 받은 동의를 기록 (문자 · 통화 · 현장 서면 등) */
export class ChangeApproveDto {
  @IsString()
  @Length(2, 200, {
    message: '어떻게 동의받았는지 적어 주세요 (예: 12/22 통화로 동의).',
  })
  note!: string;
}

/** 손님 동의 서명 (고객 페이지) */
export class ChangeSignDto {
  @IsString() @Length(1, 30, { message: '이름을 적어 주세요.' }) name!: string;
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}$/, { message: '휴대폰 번호 뒤 4자리를 숫자로 적어 주세요.' })
  phone4?: string;
  @IsBoolean() agree!: boolean;
  @IsString()
  @Length(100, 90_000, { message: '서명을 다시 해 주세요.' })
  signature!: string;
  @IsOptional() @IsString() @Length(0, 64) clientIp?: string;
  @IsOptional() @IsString() @Length(0, 300) clientUa?: string;
}
