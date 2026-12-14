import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Length,
  MinLength,
} from 'class-validator';

/** 콘솔에서 만들 수 있는 종류. 운영자 계정은 스크립트(user:create-admin --operator)로만 만든다 */
export const STAFF_KINDS = ['ADMIN', 'STAFF'] as const;
export type StaffKind = (typeof STAFF_KINDS)[number];

export class CreateUserDto {
  @IsString() @Length(1, 30) name!: string;
  @IsEmail() email!: string;
  @IsString()
  @MinLength(8, { message: '비밀번호는 8자 이상이에요.' })
  password!: string;
  @IsIn(STAFF_KINDS) kind!: StaffKind;
  @IsOptional() @IsBoolean() canApprove?: boolean;
  @IsOptional() @IsBoolean() canSeeCost?: boolean;
}

export class UpdateUserDto {
  @IsOptional() @IsString() @Length(1, 30) name?: string;
  @IsOptional() @IsIn(STAFF_KINDS) kind?: StaffKind;
  @IsOptional() @IsBoolean() canApprove?: boolean;
  @IsOptional() @IsBoolean() canSeeCost?: boolean;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @Length(9, 20) phone?: string;
}

export class PermissionsDto {
  /** { 메뉴키: 'NONE' | 'READ' | 'WRITE' } */
  @IsObject() permissions!: Record<string, 'NONE' | 'READ' | 'WRITE'>;
}

export class ResetPasswordDto {
  @IsString()
  @MinLength(8, { message: '비밀번호는 8자 이상이에요.' })
  password!: string;
}
