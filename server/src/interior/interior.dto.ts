import { ProjectStatus } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  LEAD_STATUS_KEYS,
  type LeadLogKindKey,
  type LeadStatusKey,
} from '@the-besir/shared';

const LOG_KINDS: LeadLogKindKey[] = [
  'NOTE',
  'CALL',
  'VISIT',
  'SURVEY',
  'MESSAGE',
  'SCHEDULE',
];

/** null 을 보내면 값을 지운다 */
const Nullable = () => ValidateIf((_, v) => v !== null);

export class CreateLeadDto {
  @IsString() @Length(1, 40) name!: string;
  @IsOptional() @IsString() @Length(0, 20) phone?: string;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsOptional() @IsString() @Length(0, 60) siteName?: string;
  @IsOptional() @IsInt() @Min(0) @Max(2000) areaPyeong?: number;
  @IsOptional() @IsInt() @Min(0) budget?: number;
  @IsOptional() @IsString() @Length(1, 30) source?: string;
  @IsOptional() @IsDateString() receivedAt?: string;
  @IsOptional() @IsString() managerId?: string;
  @IsOptional() @IsString() @Length(0, 2000) memo?: string;
  @IsOptional() @IsString() @Length(0, 30) preferredStyle?: string;
  @IsOptional() @IsString() @Length(0, 30) desiredTiming?: string;
}

export class UpdateLeadDto {
  @IsOptional() @IsString() @Length(1, 40) name?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) phone?: string | null;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 60) siteName?: string | null;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(2000) areaPyeong?:
    number | null;
  @IsOptional() @Nullable() @IsInt() @Min(0) budget?: number | null;
  @IsOptional() @IsString() @Length(1, 30) source?: string;
  @IsOptional() @IsIn(LEAD_STATUS_KEYS) status?: LeadStatusKey;
  @IsOptional() @IsDateString() receivedAt?: string;
  @IsOptional() @Nullable() @IsDateString() appointmentAt?: string | null;
  @IsOptional() @Nullable() @IsString() managerId?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 2000) memo?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) preferredStyle?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) desiredTiming?:
    string | null;
}

export class CreateLogDto {
  @IsIn(LOG_KINDS) kind!: LeadLogKindKey;
  @IsString() @Length(1, 4000) content!: string;
  @IsOptional() @IsDateString() scheduledAt?: string;
}

export class UpdateLogDto {
  @IsOptional() @IsString() @Length(1, 4000) content?: string;
  @IsOptional() @Nullable() @IsDateString() scheduledAt?: string | null;
  @IsOptional() @IsBoolean() done?: boolean;
}

/** 계약 전환: 문의 → 현장 */
export class ConvertLeadDto {
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsInt() @Min(0) contractAmount!: number;
  @IsOptional() @IsDateString() contractDate?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
  @IsOptional() @IsString() managerId?: string;
  /** 계약한 견적 버전. 주면 그 견적을 '계약'으로 바꾸고 현장에 잇는다 */
  @IsOptional() @IsString() estimateId?: string;
}

export class UpdateProjectDto {
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(2000) areaPyeong?:
    number | null;
  @IsOptional() @IsInt() @Min(0) contractAmount?: number;
  @IsOptional() @Nullable() @IsDateString() contractDate?: string | null;
  @IsOptional() @Nullable() @IsDateString() startDate?: string | null;
  @IsOptional() @Nullable() @IsDateString() endDate?: string | null;
  /** DB 에 있는 상태만 받는다. 화면의 새 상태(견적중 · 중단 · 상담중)는 ProjectStatus enum 에 더하면 바로 받는다 */
  @IsOptional() @IsIn(Object.values(ProjectStatus)) status?: ProjectStatus;
  @IsOptional() @Nullable() @IsString() managerId?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 4000) memo?: string | null;
}
