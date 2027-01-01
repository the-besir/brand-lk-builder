import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';

/** 표시용 아이디 · 메모만 받는다. 비밀번호 · 토큰 칸은 일부러 없다(맥미니 · 서버 환경변수에만) */
/** 아이디 · 비밀번호로 연결하는 계정(오늘의집). 비밀번호는 암호화해 두고 응답 · 로그에 내보내지 않는다 */
export class AccountLoginDto {
  @IsString()
  @Length(1, 100)
  username!: string;
  @IsString()
  @Length(1, 200)
  password!: string;
}

/** 리틀리 문의가 적히는 구글 시트 주소 */
export class LitlySheetDto {
  @IsString()
  @Length(10, 500)
  url!: string;
}

/** 리틀리 칸 맞추기: 자리마다 시트 칸 이름. '' 는 없음, 빠진 자리는 자동 */
export class LitlyMapDto {
  @IsOptional()
  @IsString()
  @Length(0, 60)
  time?: string;
  @IsOptional()
  @IsString()
  @Length(0, 60)
  phone?: string;
  @IsOptional()
  @IsString()
  @Length(0, 60)
  name?: string;
  @IsOptional()
  @IsString()
  @Length(0, 60)
  address?: string;
  @IsOptional()
  @IsString()
  @Length(0, 60)
  area?: string;
  @IsOptional()
  @IsString()
  @Length(0, 60)
  budget?: string;
  @IsOptional()
  @IsString()
  @Length(0, 60)
  timing?: string;
  @IsOptional()
  @IsString()
  @Length(0, 60)
  message?: string;
}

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

/** 네이버 플레이스 주소 목록 (통째로 저장) */
export class NaverPlacesDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  urls!: string[];
}
