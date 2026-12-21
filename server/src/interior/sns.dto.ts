import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  ValidateIf,
} from 'class-validator';
import { SNS_PLATFORM_KEYS } from '@the-besir/shared';

export class CreateSnsPostDto {
  @IsOptional() @IsString() projectId?: string;
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(SNS_PLATFORM_KEYS, { each: true })
  platforms!: string[];
  @IsString() @Length(1, 2200) caption!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  photoIds!: string[];
}

export class UpdateSnsPostDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(SNS_PLATFORM_KEYS, { each: true })
  platforms?: string[];
  @IsOptional() @IsString() @Length(1, 2200) caption?: string;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  photoIds?: string[];
}

export class RequestSnsPostDto {
  /** 예약 시각. 없으면 승인되는 대로 */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() executeAt?:
    string | null;
}

export class MarkPostedDto {
  @IsOptional() @IsUrl({ require_protocol: true }) instagram?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) threads?: string;
}
