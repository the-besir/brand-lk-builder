import { IsString, MinLength } from 'class-validator';

export class PasswordLoginDto {
  /** 로그인 아이디. 직원은 이메일, 기본 관리자는 admin */
  @IsString() @MinLength(1) email!: string;
  @IsString() @MinLength(1) password!: string;
}

export class RefreshDto {
  @IsString() refreshToken!: string;
}

export class ChangePasswordDto {
  @IsString() current!: string;
  @IsString()
  @MinLength(8, { message: '비밀번호는 8자 이상이에요.' })
  next!: string;
}
