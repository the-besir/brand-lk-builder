import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  PAYMENT_METHODS,
  PAY_KIND_KEYS,
  type PayKindKey,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);
const TAX_MODES = ['DAILY_TAX', 'FREELANCER', 'NONE'];

export class CreateWorkerDto {
  @IsString() @Length(1, 30) name!: string;
  @IsIn(PAY_KIND_KEYS) kind!: PayKindKey;
  @IsOptional() @IsString() @Length(0, 30) trade?: string;
  @IsOptional() @IsString() @Length(0, 20) phone?: string;
  @IsOptional() @IsString() @Length(0, 100) bankAccount?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) monthly?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000) daily?: number;
  @IsOptional() @IsIn(TAX_MODES) taxMode?: string;
  @IsOptional() @IsString() @Length(0, 1000) memo?: string;
}

export class UpdateWorkerDto {
  @IsOptional() @IsString() @Length(1, 30) name?: string;
  @IsOptional() @IsIn(PAY_KIND_KEYS) kind?: PayKindKey;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) trade?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) phone?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 100) bankAccount?:
    string | null;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(100_000_000) monthly?:
    number | null;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(10_000_000) daily?:
    number | null;
  @IsOptional() @IsIn(TAX_MODES) taxMode?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) memo?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

/** 출역 한 칸 정하기. units 0 이면 지운다 */
export class SetDayDto {
  @IsString() workerId!: string;
  @IsDateString() date!: string;
  @IsOptional() @Nullable() @IsString() projectId?: string | null;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(2) units!: number;
  /** 그날 일당. 없으면 사람의 기본 일당 */
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000) rate?: number;
  @IsOptional() @IsString() @Length(0, 200) memo?: string;
}

export class GenerateStubsDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month!: string;
}

export class UpdateStubDto {
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) extra?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) deduction?: number;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) deductionNote?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 500) memo?: string | null;
  /** 출역 · 월급으로 기본급을 다시 계산 */
  @IsOptional() @IsBoolean() recalc?: boolean;
  @IsOptional() @IsIn(['DRAFT', 'PAID']) status?: 'DRAFT' | 'PAID';
  @IsOptional() @IsDateString() paidAt?: string;
  @IsOptional() @IsIn(PAYMENT_METHODS) method?: string;
}
