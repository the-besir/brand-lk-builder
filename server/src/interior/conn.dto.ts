import { IsOptional, IsString, Length, ValidateIf } from 'class-validator';

/** 표시용 아이디 · 메모만 받는다. 비밀번호 · 토큰 칸은 일부러 없다(맥미니 · 서버 환경변수에만) */
export class UpdateAccountDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 60)
  username?: string | null;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 200)
  note?: string | null;
}
