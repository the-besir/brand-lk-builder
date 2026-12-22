import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ESTIMATE_STATUS_KEYS,
  type EstimateStatusKey,
} from '@the-besir/shared';

/** 새 견적: 빈 견적 또는 다른 버전(copyFrom)을 복사 */
export class CreateEstimateDto {
  @IsString() leadId!: string;
  @IsOptional() @IsString() copyFrom?: string;
  @IsOptional() @IsString() @Length(1, 80) title?: string;
}

export class EstimateItemDto {
  /** 이미 있는 줄이면 id (원가 열람 권한이 없는 사람이 저장해도 원가를 지키는 데 쓴다) */
  @IsOptional() @IsString() id?: string;
  @IsString() @Length(1, 30) space!: string;
  @IsString() @Length(1, 30) trade!: string;
  @IsString() @Length(1, 100) name!: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 100)
  spec?: string | null;
  @IsString() @Length(1, 10) unit!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000) qty!: number;
  @IsInt() @Min(0) @Max(2_000_000_000) price!: number;
  /** 원가 열람 권한이 있을 때만 쓴다 */
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) cost?: number;
  /** 마감재 라이브러리에서 넣은 줄 */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  materialId?: string | null;
}

/** 견적 저장: 머리 정보와 줄 전체를 한 번에 바꾼다 */
export class SaveEstimateDto {
  @IsString() @Length(1, 80) title!: string;
  @IsDateString() date!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) discountPct!: number;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 2000)
  memo?: string | null;
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => EstimateItemDto)
  items!: EstimateItemDto[];
}

export class EstimateStatusDto {
  @IsIn(ESTIMATE_STATUS_KEYS) status!: EstimateStatusKey;
}

/** 손님 견적 링크 켜기 · 끄기 · 새로 만들기 */
export class EstimateLinkDto {
  @IsOptional() @IsBoolean() on?: boolean;
  @IsOptional() @IsBoolean() regenerate?: boolean;
}
