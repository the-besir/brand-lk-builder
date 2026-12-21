import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { LEAD_SOURCES } from '@the-besir/shared';

export class SetSpendDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month!: string;
  @IsIn(LEAD_SOURCES) channel!: string;
  /** 0 이면 그 달 그 채널 광고비를 지운다 */
  @IsInt() @Min(0) @Max(1_000_000_000) amount!: number;
  @IsOptional() @IsString() @Length(0, 200) memo?: string;
}
