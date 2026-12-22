import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  Length,
  ValidateIf,
} from 'class-validator';
import { TRADES } from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);

export class CreatePunchDto {
  @IsOptional() @IsString() @Length(0, 30) location?: string;
  @IsOptional() @IsIn(TRADES) trade?: string;
  @IsOptional() @IsString() vendorId?: string;
  @IsString() @Length(1, 300) content!: string;
  @IsOptional() @IsDateString() dueDate?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  photoIds?: string[];
}

export class UpdatePunchDto {
  @IsOptional() @IsString() @Length(0, 30) location?: string;
  @IsOptional()
  @Nullable()
  @IsIn(TRADES)
  trade?: string | null;
  @IsOptional() @Nullable() @IsString() vendorId?: string | null;
  @IsOptional() @IsString() @Length(1, 300) content?: string;
  @IsOptional() @Nullable() @IsDateString() dueDate?: string | null;
}

export class DonePunchDto {
  @IsOptional() @IsString() @Length(0, 300) note?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  photoIds?: string[];
}

export class AddPunchPhotosDto {
  @IsIn(['전', '후']) kind!: '전' | '후';
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  photoIds!: string[];
}

/** 손님이 고객 페이지에서 적는 손볼 곳 */
export class SharePunchDto {
  @IsOptional() @IsString() @Length(0, 30) location?: string;
  @IsString() @Length(2, 300) content!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  photoIds?: string[];
}
