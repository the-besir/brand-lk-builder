import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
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
  OFFICE_ALARM_KEYS,
  PROJECT_STATE_KEYS,
  type OfficeAlarmKey,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);

/** 내 홈 화면 구성: 칸 순서 · 끈 칸 (사람마다) */
export class HomeLayoutDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 80, { each: true })
  order!: string[];
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 80, { each: true })
  off!: string[];
}

export class HomeGroupDto {
  @IsString() @Length(1, 80) name!: string;
  @IsArray()
  @ArrayMaxSize(20)
  @IsIn(PROJECT_STATE_KEYS, { each: true })
  states!: string[];
}

/** 회사 전체 홈의 프로젝트 칸 (이름 → 묶을 상태) */
export class HomeGroupsDto {
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => HomeGroupDto)
  groups!: HomeGroupDto[];
}

export class HomeItemsQueryDto {
  @IsOptional() @IsString() @Length(1, 40) projectId?: string;
}

export class HomeCheckDto {
  @IsBoolean() checked!: boolean;
}

/** 고객 페이지에서 가전 · 가구 등록 (share 묶음이 부른다) */
export class HomeClientItemDto {
  @IsIn(['APPLIANCE', 'FURNITURE']) kind!: 'APPLIANCE' | 'FURNITURE';
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 80) model?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 80) size?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 500) url?: string | null;
}

/** 마감재 보기 설정: 고른 마감재들에 공정을 붙이거나 상담 화면에서 숨긴다 */
export class HomeMaterialsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  ids!: string[];
  @IsOptional() @IsBoolean() hidden?: boolean;
  @IsOptional() @IsString() @Length(0, 40) trade?: string;
}

export class HomeNoticeDto {
  @IsString() @Length(1, 80) title!: string;
  @IsOptional() @IsString() @Length(0, 4000) body?: string;
  @IsOptional() @Nullable() @IsDateString() startsOn?: string | null;
  @IsOptional() @Nullable() @IsDateString() endsOn?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class HomeFeedbackDto {
  @IsString() @Length(1, 80) title!: string;
  @IsString() @Length(1, 2000) content!: string;
  @IsOptional() @IsBoolean() shared?: boolean;
}

export class HomeTaskAlarmDto {
  @Nullable() @IsIn(OFFICE_ALARM_KEYS) alarm!: OfficeAlarmKey | null;
}

export class HomeOrderItemDto {
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsString() @Length(0, 40) brand?: string;
  @IsOptional() @IsString() @Length(0, 120) spec?: string;
  @IsOptional() @IsString() @Length(0, 12) unit?: string;
  @Type(() => Number) @IsNumber() @Min(0.001) @Max(1_000_000) qty!: number;
  @IsOptional() @IsString() @Length(0, 200) note?: string;
}

/** 창고에 저장 · 고치기 */
export class HomeWarehouseDto {
  @IsString() @Length(1, 40) trade!: string;
  @IsString() @Length(1, 40) title!: string;
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => HomeOrderItemDto)
  items!: HomeOrderItemDto[];
}

/** 홈 AI 요약: 화면이 만든 오늘 홈 문장 */
export class HomeSummaryDto {
  @IsString() @Length(10, 12000) text!: string;
}
