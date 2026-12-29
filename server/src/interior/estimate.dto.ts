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
  PRICE_BASIS_KEYS,
  TRADES,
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
  /** 견적 단가표 · 템플릿에서 넣은 새 줄 (저장할 때 원가를 단가표 원가로 채운다, 저장하지는 않는다) */
  @IsOptional() @IsString() priceItemId?: string;
}

/** 경비 · 요율 한 줄: 직접 적은 줄 합계 × 요율(%) */
export class EstimateFeeDto {
  @IsString() @Length(1, 30) name!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) rate!: number;
}

/** 견적 덧붙임 (externalRef.extra 에 둔다) */
export class EstimateExtraDto {
  @IsOptional() @IsBoolean() vatIn?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) cut?: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => EstimateFeeDto)
  fees?: EstimateFeeDto[];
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
  /** 부가세 포함 단가 · 단수 조정 · 경비 요율 */
  @IsOptional()
  @ValidateNested()
  @Type(() => EstimateExtraDto)
  extra?: EstimateExtraDto;
  /** 화면을 연 때의 저장 횟수(rev). 그사이 다른 사람이 저장했으면 덮어쓰지 않는다 */
  @IsOptional() @IsInt() @Min(0) base?: number;
}

export class EstimateStatusDto {
  @IsIn(ESTIMATE_STATUS_KEYS) status!: EstimateStatusKey;
}

/** 손님 견적 링크 켜기 · 끄기 · 새로 만들기 */
export class EstimateLinkDto {
  @IsOptional() @IsBoolean() on?: boolean;
  @IsOptional() @IsBoolean() regenerate?: boolean;
}

/* ── 견적 단가표 · 템플릿 ── */

export class PriceItemDto {
  @IsIn(TRADES, { message: '공종을 골라 주세요.' })
  trade!: string;
  @IsOptional() @IsString() @Length(1, 30) space?: string;
  @IsString()
  @Length(1, 100, { message: '품명을 1~100자로 적어 주세요.' })
  name!: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 100)
  spec?: string | null;
  @IsString() @Length(1, 10) unit!: string;
  @IsInt() @Min(0) @Max(2_000_000_000) price!: number;
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) cost?: number;
  @IsOptional() @IsIn(PRICE_BASIS_KEYS) basis?: string;
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(100_000)
  qty?: number;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 200)
  memo?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class UpdatePriceItemDto {
  @IsOptional()
  @IsIn(TRADES, { message: '공종을 골라 주세요.' })
  trade?: string;
  @IsOptional() @IsString() @Length(1, 30) space?: string;
  @IsOptional() @IsString() @Length(1, 100) name?: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 100)
  spec?: string | null;
  @IsOptional() @IsString() @Length(1, 10) unit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) price?: number;
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) cost?: number;
  @IsOptional() @IsIn(PRICE_BASIS_KEYS) basis?: string;
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(100_000)
  qty?: number;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 200)
  memo?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class TemplateItemDto {
  @IsString() priceItemId!: string;
  @IsString() @Length(1, 30) space!: string;
  @IsIn(PRICE_BASIS_KEYS) basis!: string;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(100_000) qty!: number;
}

export class TemplateDto {
  @IsString()
  @Length(1, 60, { message: '템플릿 이름을 1~60자로 적어 주세요.' })
  name!: string;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Length(0, 300)
  desc?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => TemplateItemDto)
  items!: TemplateItemDto[];
}

export class TemplateFromEstimateDto {
  @IsString() estimateId!: string;
  @IsOptional() @IsString() @Length(0, 60) name?: string;
}
