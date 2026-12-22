import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

/** 회사 정보 · 견적 문구. 보낸 칸만 바뀐다 */
export class UpdateCompanyDto {
  @IsOptional()
  @IsString()
  @Length(1, 40, { message: '회사 이름을 적어 주세요(40자까지).' })
  name?: string;
  @IsOptional() @IsString() @Length(0, 60) sub?: string;
  @IsOptional() @IsString() @Length(0, 30) ceo?: string;
  @IsOptional()
  @IsString()
  @Matches(/^(|\d{3}-?\d{2}-?\d{5})$/, {
    message: '사업자등록번호는 숫자 10자리예요.',
  })
  bizNo?: string;
  @IsOptional() @IsString() @Length(0, 120) address?: string;
  @IsOptional()
  @IsString()
  @Matches(/^(|[\d-]{8,14})$/, { message: '전화번호를 다시 확인해 주세요.' })
  phone?: string;
  @IsOptional()
  @IsString()
  @Matches(/^(|[^\s@]+@[^\s@]+\.[^\s@]+)$/, {
    message: '이메일을 다시 확인해 주세요.',
  })
  email?: string;
  @IsOptional() @IsString() @Length(0, 20) bank?: string;
  @IsOptional()
  @IsString()
  @Matches(/^(|[\d-]{6,24})$/, {
    message: '계좌번호는 숫자와 - 만 적어 주세요.',
  })
  account?: string;
  @IsOptional() @IsString() @Length(0, 30) holder?: string;
  @IsOptional()
  @IsInt()
  @Min(1, { message: '유효 기간은 1~180일이에요.' })
  @Max(180, { message: '유효 기간은 1~180일이에요.' })
  validDays?: number;
  @IsOptional()
  @IsString()
  @Length(0, 1000, { message: '비고는 1,000자까지예요.' })
  estimateNotes?: string;
  @IsOptional()
  @IsString()
  @Length(0, 5000, { message: '계약 조항은 5,000자까지예요.' })
  contractTerms?: string;
  @IsOptional()
  @IsString()
  @Matches(/^(|https:\/\/\S{6,300})$/, {
    message: '리뷰 주소는 https:// 로 시작하는 주소예요.',
  })
  reviewUrl?: string;
}
