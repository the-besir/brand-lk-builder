import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Length,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  INSPECTION_MAX_ITEMS,
  INSPECTION_RESULT_KEYS,
  type InspectionResult,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);

export class InspectionItemDto {
  @IsOptional() @IsString() @Length(1, 10) key?: string;
  @IsString() @Length(1, 100) label!: string;
  @IsOptional()
  @Nullable()
  @IsIn(INSPECTION_RESULT_KEYS)
  result?: InspectionResult | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 300) note?: string | null;
}

export class InspectionPhotoDto {
  @IsString() fileId!: string;
  @IsOptional() @IsString() @Length(1, 10) itemKey?: string;
}

/** 점검표 저장 (없으면 만든다). done 이면 점검 끝 → '고칠 것'은 손볼 곳으로 */
export class SaveInspectionDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(INSPECTION_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => InspectionItemDto)
  items?: InspectionItemDto[];
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) note?: string | null;
  @IsOptional() @IsBoolean() shared?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => InspectionPhotoDto)
  photos?: InspectionPhotoDto[];
  @IsOptional() @IsBoolean() done?: boolean;
}
