import {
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
} from 'class-validator';
import { MATERIAL_CATEGORIES } from '@the-besir/shared';

/** null 을 보내면 값을 지운다 */
const Nullable = () => ValidateIf((_, v) => v !== null);

export class CreateMaterialDto {
  @IsIn(MATERIAL_CATEGORIES) category!: string;
  @IsOptional() @IsString() @Length(0, 40) brand?: string;
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsString() @Length(0, 120) spec?: string;
  @IsOptional() @IsString() @Length(1, 10) unit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) price?: number;
  /** 원가. 원가 열람 권한이 있을 때만 저장된다 */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) cost?: number;
  @IsOptional() @IsString() vendorId?: string;
  /** /files/upload/material 로 올린 사진 */
  @IsOptional() @IsString() photoId?: string;
  @IsOptional() @IsString() @Length(0, 1000) memo?: string;
}

export class UpdateMaterialDto {
  @IsOptional() @IsIn(MATERIAL_CATEGORIES) category?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 40) brand?: string | null;
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 120) spec?: string | null;
  @IsOptional() @IsString() @Length(1, 10) unit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) price?: number;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(1_000_000_000) cost?:
    number | null;
  @IsOptional() @Nullable() @IsString() vendorId?: string | null;
  @IsOptional() @Nullable() @IsString() photoId?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) memo?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class CreateFinishDto {
  @IsString() @Length(1, 20) space!: string;
  @IsOptional() @IsIn(MATERIAL_CATEGORIES) category?: string;
  /** 라이브러리에서 고르면 이름 · 사양 · 단위를 거기서 채운다 */
  @IsOptional() @IsString() materialId?: string;
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @IsString() @Length(0, 120) spec?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) qty?: number;
  @IsOptional() @IsString() @Length(1, 10) unit?: string;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}

export class UpdateFinishDto {
  @IsOptional() @IsString() @Length(1, 20) space?: string;
  @IsOptional() @IsIn(MATERIAL_CATEGORIES) category?: string;
  @IsOptional() @Nullable() @IsString() materialId?: string | null;
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 120) spec?: string | null;
  @IsOptional() @Nullable() @IsNumber() @Min(0) @Max(1_000_000) qty?:
    number | null;
  @IsOptional() @Nullable() @IsString() @Length(1, 10) unit?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 500) note?: string | null;
  /** 후보 ↔ 고객 확정. 발주는 order 로만 */
  @IsOptional() @IsIn(['CANDIDATE', 'CONFIRMED']) status?:
    'CANDIDATE' | 'CONFIRMED';
  @IsOptional() @IsInt() @Min(0) sort?: number;
}

/** 확정한 마감재를 발주 요청(지출)으로 넘긴다 */
export class OrderFinishDto {
  @IsInt() @Min(0) @Max(2_000_000_000) amount!: number;
  @IsOptional() @IsString() vendorId?: string;
  @IsOptional() @IsDateString() needBy?: string;
  @IsOptional() @IsString() @Length(0, 1000) memo?: string;
}
