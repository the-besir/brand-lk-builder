import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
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
  @ArrayMaxSize(20)
  @IsString({ each: true })
  sections?: string[];
  /** 순서만 바꿀 때 화면이 함께 보내요. 순서는 sections 배열 순서 그대로 저장돼요. */
  @IsOptional() @IsBoolean() saveOrder?: boolean;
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

/** 준공 확인 요청 · 기록 */
export class CompletionRequestDto {
  @IsDateString({}, { message: '준공일을 골라 주세요.' }) completedOn!: string;
  /** 남은 손볼 곳 (한 줄에 하나) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @Length(1, 200, { each: true })
  punch?: string[];
  @IsOptional() @IsBoolean() replace?: boolean;
}

export class CompletionRecordDto extends CompletionRequestDto {
  @IsString()
  @Length(2, 200, {
    message:
      '어떻게 확인받았는지 적어 주세요 (예: 12/22 현장에서 종이 확인서에 서명).',
  })
  note!: string;
}
