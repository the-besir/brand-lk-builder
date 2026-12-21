import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  Length,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { WEATHER } from '@the-besir/shared';

/** null 을 보내면 값을 지운다 */
const Nullable = () => ValidateIf((_, v) => v !== null);

/** 공정표 자동 생성. 공정이 이미 있으면 replace 가 true 여야 지우고 다시 만든다 */
export class AutoScheduleDto {
  @IsOptional() @IsDateString() start?: string;
  @IsOptional() @IsBoolean() replace?: boolean;
}

export class CreateTaskDto {
  @IsString() @Length(1, 30) trade!: string;
  @IsString() @Length(1, 60) name!: string;
  @IsDateString() startDate!: string;
  @IsDateString() endDate!: string;
  @IsOptional() @IsString() @Length(0, 60) vendor?: string;
  @IsOptional() @IsString() @Length(0, 500) memo?: string;
}

export class UpdateTaskDto {
  @IsOptional() @IsString() @Length(1, 30) trade?: string;
  @IsOptional() @IsString() @Length(1, 60) name?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional() @Nullable() @IsString() @Length(0, 60) vendor?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 500) memo?: string | null;
  /** 끝나는 날이 늦어지거나 당겨지면 뒤 공정도 같은 날수만큼 민다 */
  @IsOptional() @IsBoolean() shiftFollowing?: boolean;
}

export class PhotoInputDto {
  @IsString() fileId!: string;
  @IsOptional() @IsString() @Length(0, 30) trade?: string;
  @IsOptional() @IsString() @Length(0, 200) caption?: string;
}

export class CreateSiteLogDto {
  @IsDateString() date!: string;
  @IsOptional() @IsIn(WEATHER) weather?: string;
  @IsOptional() @IsString() @Length(0, 200) workers?: string;
  @IsString() @Length(1, 4000) content!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PhotoInputDto)
  photos?: PhotoInputDto[];
}

export class UpdateSiteLogDto {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @Nullable() @IsIn(WEATHER) weather?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) workers?: string | null;
  @IsOptional() @IsString() @Length(1, 4000) content?: string;
}

/** 일지 없이 사진만 올리기 (또는 기존 일지에 더하기) */
export class AddPhotosDto {
  @IsOptional() @IsString() logId?: string;
  @IsOptional() @IsDateString() takenAt?: string;
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PhotoInputDto)
  photos!: PhotoInputDto[];
}

export class UpdatePhotoDto {
  @IsOptional() @Nullable() @IsString() @Length(0, 30) trade?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) caption?: string | null;
  /** 고객 페이지에서 숨김 */
  @IsOptional() @IsBoolean() hidden?: boolean;
}
