import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import {
  AS_PHOTO_KINDS,
  AS_SOURCES,
  AS_STATUS_KEYS,
  type AsStatusKey,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);

export class AsPhotoInputDto {
  @IsString() fileId!: string;
  @IsOptional() @IsIn(AS_PHOTO_KINDS) kind?: string;
}

export class CreateAsDto {
  @IsString() projectId!: string;
  @IsOptional() @IsString() @Length(0, 30) trade?: string;
  @IsString() @Length(1, 100) title!: string;
  @IsOptional() @IsString() @Length(0, 2000) content?: string;
  @IsOptional() @IsIn(AS_SOURCES) source?: string;
  @IsOptional() @IsString() @Length(0, 30) reporterName?: string;
  @IsOptional() @IsString() @Length(0, 20) reporterPhone?: string;
  @IsOptional() @IsDateString() visitAt?: string;
  @IsOptional() @IsString() vendorId?: string;
  @IsOptional() @IsString() assigneeId?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AsPhotoInputDto)
  photos?: AsPhotoInputDto[];
}

export class UpdateAsDto {
  @IsOptional() @Nullable() @IsString() @Length(0, 30) trade?: string | null;
  @IsOptional() @IsString() @Length(1, 100) title?: string;
  @IsOptional() @IsString() @Length(0, 2000) content?: string;
  @IsOptional() @IsIn(AS_SOURCES) source?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) reporterName?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) reporterPhone?:
    string | null;
  @IsOptional() @IsIn(AS_STATUS_KEYS) status?: AsStatusKey;
  @IsOptional() @Nullable() @IsDateString() visitAt?: string | null;
  @IsOptional() @Nullable() @IsString() vendorId?: string | null;
  @IsOptional() @Nullable() @IsString() assigneeId?: string | null;
  @IsOptional() @IsBoolean() charged?: boolean;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(1_000_000_000) cost?:
    number | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 2000) resolution?:
    string | null;
}

export class AddAsPhotosDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AsPhotoInputDto)
  photos!: AsPhotoInputDto[];
}

/** 손님이 고객 페이지에서 접수 */
export class ShareAsDto {
  @IsOptional() @IsString() @Length(0, 30) trade?: string;
  @IsString() @Length(1, 100) title!: string;
  @IsOptional() @IsString() @Length(0, 2000) content?: string;
  @IsOptional() @IsString() @Length(0, 30) reporterName?: string;
  @IsOptional() @IsString() @Length(0, 20) reporterPhone?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  photoIds?: string[];
}
