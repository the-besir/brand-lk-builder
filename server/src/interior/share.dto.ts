import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';

export class UpdateShareDto {
  @IsOptional() @IsBoolean() on?: boolean;
  /** sched · photos · finish · pay */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  sections?: string[];
  /** 링크를 새로 만든다(전 링크는 막힌다) */
  @IsOptional() @IsBoolean() regenerate?: boolean;
}

/** 손님 계약 서명 */
export class ContractSignDto {
  @IsString() @Length(1, 30, { message: '이름을 적어 주세요.' }) name!: string;
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}$/, { message: '휴대폰 번호 뒤 4자리를 숫자로 적어 주세요.' })
  phone4?: string;
  @IsBoolean() agree!: boolean;
  @IsString()
  @Length(100, 90_000, { message: '서명을 다시 해 주세요.' })
  signature!: string;
  /** 포털이 넘겨 주는 손님 접속 정보 (기록용) */
  @IsOptional() @IsString() @Length(0, 64) clientIp?: string;
  @IsOptional() @IsString() @Length(0, 300) clientUa?: string;
}

export class ContractRequestDto {
  @IsOptional() @IsBoolean() replace?: boolean;
}
