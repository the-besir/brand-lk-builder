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
  @IsString()
  @Length(1, 30, { message: '이름은 30자까지 적어 주세요.' })
  name!: string;
  @IsString()
  @Length(9, 20, { message: '연락처를 다시 확인해 주세요.' })
  phone!: string;
  @IsOptional() @IsString() @Length(0, 20) ch?: string;
  @IsOptional()
  @IsString()
  @Length(0, 200, { message: '주소는 200자까지예요.' })
  address?: string;
  @IsOptional()
  @IsInt()
  @Min(1, { message: '평수를 확인해 주세요.' })
  @Max(2000, { message: '평수를 확인해 주세요.' })
  areaPyeong?: number;
  @IsOptional()
  @IsIn(INQUIRY_SCOPES, { message: '공사 범위를 다시 골라 주세요.' })
  scope?: string;
  @IsOptional()
  @IsIn(DESIRED_TIMING, { message: '희망 시기를 다시 골라 주세요.' })
  desiredTiming?: string;
  /** 생각하는 예산(만원) */
  @IsOptional()
  @IsInt()
  @Min(0, { message: '예산을 확인해 주세요.' })
  @Max(1_000_000, { message: '예산을 확인해 주세요.' })
  budgetMan?: number;
  @IsOptional()
  @IsString()
  @Length(0, 2000, { message: '내용은 2,000자까지예요.' })
  message?: string;
  @IsBoolean()
  @Equals(true, { message: '개인정보 수집 · 이용에 동의해 주세요.' })
  consent!: boolean;
  @IsOptional() @IsString() @Length(0, 300) ref?: string;
  @IsOptional() @IsString() @Length(0, 200) website?: string;
}
