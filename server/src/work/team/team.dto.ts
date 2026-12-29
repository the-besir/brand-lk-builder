import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  JOB_COLORS,
  LINK_PHONE_MODES,
  PAY_TYPE_KEYS,
  VENDOR_KINDS,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);
const ROLES = ['OWNER', 'GM', 'LEAD', 'MEMBER'];
const KINDS = Object.keys(VENDOR_KINDS);

/* ───────── 팀원 ───────── */

export class MemberPatchDto {
  @IsOptional() @IsString() @Length(1, 30) name?: string;
  @IsOptional() @IsEmail() @Length(3, 120) email?: string;
  @IsOptional() @IsString() @Length(0, 20) phone?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 10) joinedOn?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) jobRole?: string | null;
  @IsOptional() @IsIn(ROLES) role?: string;
  /** '' 이면 팀 미배정 */
  @IsOptional() @IsString() @Length(0, 60) teamId?: string;
  /** null 이면 개인 예외를 지운다 */
  @IsOptional() @Nullable() @IsObject() perms?: Record<string, boolean> | null;
}

export class OrderDto {
  @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[];
}

export class PasswordDto {
  @IsString() @Length(8, 72) password!: string;
}

export class OrgDto {
  @IsBoolean() enabled!: boolean;
}

export class ApprovalDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() leave?: boolean;
  @IsOptional() @IsBoolean() purchase?: boolean;
  @IsOptional() @IsBoolean() issue?: boolean;
}

export class RolePermsDto {
  /** { GM, LEAD, MEMBER: { [권한]: boolean } } */
  @IsObject() perms!: Record<string, Record<string, boolean>>;
}

/* ───────── 직무 · 팀 ───────── */

export class JobRoleCreateDto {
  @IsString() @Length(1, 20) label!: string;
  @IsOptional() @IsIn(JOB_COLORS) colorKey?: string;
}
export class JobRolePatchDto {
  @IsOptional() @IsString() @Length(1, 20) label?: string;
  @IsOptional() @IsIn(JOB_COLORS) colorKey?: string;
}

export class TeamCreateDto {
  @IsString() @Length(1, 20) name!: string;
  @IsOptional() @IsIn(JOB_COLORS) colorKey?: string;
}
export class TeamPatchDto {
  @IsOptional() @IsString() @Length(1, 20) name?: string;
  @IsOptional() @IsIn(JOB_COLORS) colorKey?: string;
}

export class ProjectTeamDto {
  /** '' 이면 배정을 푼다 */
  @IsString() @Length(0, 60) teamId!: string;
}

/* ───────── 초대 ───────── */

export class InviteDto {
  @IsString() @Length(1, 30) name!: string;
  @IsString() @Length(1, 20) jobRole!: string;
  @IsIn(['ALIMTALK', 'LINK']) method!: 'ALIMTALK' | 'LINK';
  @IsOptional() @IsString() @Length(0, 20) phone?: string;
}

export class AcceptDto {
  @IsEmail() @Length(3, 120) email!: string;
  @IsString() @Length(8, 72) password!: string;
}

/* ───────── 협력팀 · 거래처 ───────── */

export class VendorSaveDto {
  @IsOptional() @IsIn(KINDS) kind?: string;
  @IsOptional() @IsString() @Length(1, 60) name?: string;
  @IsOptional() @IsString() @Length(0, 30) alias?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  trades?: string[];
  @IsOptional() @Nullable() @IsString() @Length(0, 30) contactName?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) phone?: string | null;
  @IsOptional() @Nullable() @IsIn(PAY_TYPE_KEYS) payType?: string | null;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(1_000_000_000) unitPrice?:
    number | null;
  @IsOptional() @IsString() @Length(0, 10) unit?: string;
  @IsOptional() @IsBoolean() taxOnUs?: boolean;
  @IsOptional() @IsString() @Length(0, 20) payMethod?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) payTerm?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 100) bankAccount?:
    string | null;
  @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) memo?: string | null;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsOptional() @IsString() @Length(0, 200) homepage?: string;
  @IsOptional() @IsBoolean() favorite?: boolean;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class IdsDto {
  @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[];
}

export class VendorPersonDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @Length(1, 30) name!: string;
  @IsOptional() @IsString() @Length(0, 20) phone?: string;
  @IsOptional() @IsString() @Length(0, 20) role?: string;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(100_000_000) dayPay?:
    number | null;
  @IsOptional() @IsString() @Length(0, 100) account?: string;
  @IsOptional() @IsBoolean() tax33?: boolean;
  @IsOptional() @IsBoolean() lead?: boolean;
}

export class VendorPeopleDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => VendorPersonDto)
  members!: VendorPersonDto[];
}

export class LinkDto {
  @IsOptional() @IsBoolean() on?: boolean;
  @IsOptional() @IsBoolean() regenerate?: boolean;
}

export class LinkSettingDto {
  @IsIn(Object.keys(LINK_PHONE_MODES)) phoneMode!: string;
}

export class ImportRowDto {
  @IsString() @Length(1, 60) name!: string;
  @IsOptional() @IsString() @Length(0, 30) alias?: string;
  @IsOptional() @IsString() @Length(0, 200) trades?: string;
  @IsOptional() @IsString() @Length(0, 30) contactName?: string;
  @IsOptional() @IsString() @Length(0, 30) phone?: string;
  @IsOptional() @IsString() @Length(0, 30) unitPrice?: string;
  @IsOptional() @IsString() @Length(0, 100) bankAccount?: string;
  @IsOptional() @IsString() @Length(0, 1000) memo?: string;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsOptional() @IsString() @Length(0, 200) homepage?: string;
}

export class ImportDto {
  @IsIn(KINDS) kind!: 'PARTNER' | 'SUPPLIER';
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ImportRowDto)
  rows!: ImportRowDto[];
}

/** 협력팀 보고 (일정 모아보기 링크, 로그인 없음) */
export class VendorReportDto {
  @IsString() @Length(1, 30) by!: string;
  @IsOptional() @IsString() @Length(0, 1000) text?: string;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  photoIds?: string[];
}
