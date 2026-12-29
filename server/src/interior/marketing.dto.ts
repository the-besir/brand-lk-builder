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
import { LEAD_SOURCES, RETIRED_LEAD_SOURCES } from '@the-besir/shared';

export class SetSpendDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month!: string;
  /** 뺀 채널(RETIRED_LEAD_SOURCES)은 예전 광고비를 지우는 것(amount 0)만 된다 */
  @IsIn([...LEAD_SOURCES, ...RETIRED_LEAD_SOURCES]) channel!: string;
  /** 0 이면 그 달 그 채널 광고비를 지운다 */
  @IsInt() @Min(0) @Max(1_000_000_000) amount!: number;
  @IsOptional() @IsString() @Length(0, 200) memo?: string;
}
