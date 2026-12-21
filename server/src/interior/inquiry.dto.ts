import {
  Equals,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { DESIRED_TIMING, INQUIRY_SCOPES } from '@the-besir/shared';

/** 공개 문의 폼 (로그인 없음). website 는 사람에게 안 보이는 덫 칸: 채워져 오면 로봇으로 보고 조용히 버린다 */
export class PublicInquiryDto {
  @IsString() @Length(1, 30) name!: string;
  @IsString() @Length(9, 20) phone!: string;
  @IsOptional() @IsString() @Length(0, 20) ch?: string;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsOptional() @IsInt() @Min(1) @Max(2000) areaPyeong?: number;
  @IsOptional() @IsIn(INQUIRY_SCOPES) scope?: string;
  @IsOptional() @IsIn(DESIRED_TIMING) desiredTiming?: string;
  /** 생각하는 예산(만원) */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) budgetMan?: number;
  @IsOptional() @IsString() @Length(0, 2000) message?: string;
  @IsBoolean()
  @Equals(true, { message: '개인정보 수집 · 이용에 동의해 주세요.' })
  consent!: boolean;
  @IsOptional() @IsString() @Length(0, 300) ref?: string;
  @IsOptional() @IsString() @Length(0, 200) website?: string;
}
