import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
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
import { PROJECT_STATE_KEYS, type ProjectStateKey } from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);

export class ExtraCustomerDto {
  @IsString() @Length(0, 30) name!: string;
  @IsString() @Length(0, 20) phone!: string;
}

/** 프로젝트 만들기 · 고치기 (화면 projx-create · 상세 머리). 고치기는 보낸 칸만 바꾼다 */
export class PxSaveDto {
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 40) alias?: string | null;
  @IsOptional() @IsIn(PROJECT_STATE_KEYS) state?: ProjectStateKey;
  @IsOptional() @Nullable() @IsString() @Length(0, 4) colorKey?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) situationMemo?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 40) customerName?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) customerPhone?:
    string | null;
  @IsOptional() @Nullable() @IsEmail() customerEmail?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ExtraCustomerDto)
  extraCustomers?: ExtraCustomerDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  managerIds?: string[];
  @IsOptional() @Nullable() @IsString() @Length(0, 60) doorCode?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 40) source?: string | null;
  @IsOptional() @Nullable() @IsInt() @Min(0) expectedAmount?: number | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 2000) siteInfo?:
    string | null;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(120)
  asMonths?: number;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) areaText?: string | null;
  @IsOptional() @Nullable() @IsDateString() contractDate?: string | null;
  @IsOptional() @Nullable() @IsDateString() startDate?: string | null;
  @IsOptional() @Nullable() @IsDateString() endDate?: string | null;
  @IsOptional() @Nullable() @IsDateString() completedOn?: string | null;
  /** 알림톡은 아직 없다. 받기만 하고 저장하지 않는다 */
  @IsOptional() @IsBoolean() notifyOn?: boolean;
}

/** A/S 화면에서 바로 만드는 준공 현장 */
export class PxQuickDto {
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsString() @Length(0, 40) customerName?: string;
  @IsOptional() @IsString() @Length(0, 20) customerPhone?: string;
  @IsOptional() @IsDateString() completedOn?: string;
  @IsOptional() @IsBoolean() notifyOn?: boolean;
}

export class PxPinDto {
  @IsBoolean() on!: boolean;
}

export class PxLabelsDto {
  @IsObject() labels!: Record<string, string>;
}

export class PxTabsDto {
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) order!: string[];
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) off!: string[];
  @IsObject() sub!: Record<string, string[]>;
}

export class CopyPartDto {
  @IsString() @Length(0, 300) hello!: string;
  @IsString() @Length(0, 300) bye!: string;
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) show!: string[];
}

export class PxCopyDto {
  @IsOptional() @ValidateNested() @Type(() => CopyPartDto) site?: CopyPartDto;
  @IsOptional() @ValidateNested() @Type(() => CopyPartDto) sched?: CopyPartDto;
}

export class PxAsDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(120) months!: number;
}
