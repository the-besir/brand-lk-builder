import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';

export class CloseDto {
  /** 메모 (예: 타일 추가 자재로 원가 넘음) */
  @IsOptional() @IsString() @Length(0, 300) note?: string;
  /** 확인할 것(미수 · 미결제 지출 등)을 보고 그래도 마감 */
  @IsOptional() @IsBoolean() confirm?: boolean;
  /** 이미 마감한 현장을 지금 숫자로 다시 마감 */
  @IsOptional() @IsBoolean() replace?: boolean;
}

export class ReopenDto {
  @IsString()
  @Length(2, 200, {
    message: '마감을 푸는 이유를 적어 주세요 (예: 타일 업체 지출 빠짐).',
  })
  note!: string;
}
