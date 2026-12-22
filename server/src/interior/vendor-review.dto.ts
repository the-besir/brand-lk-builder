import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { TRADES } from '@the-besir/shared';

export class SaveVendorReviewDto {
  @IsString() @Length(1, 60) vendorId!: string;
  @IsString() @Length(1, 60) projectId!: string;
  @IsIn(TRADES) trade!: string;
  @IsInt() @Min(1) @Max(5) schedule!: number;
  @IsInt() @Min(1) @Max(5) quality!: number;
  @IsInt() @Min(1) @Max(5) manner!: number;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}
