import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  CHECKLIST_SORTS,
  NOISE_KEYS,
  TODO_VISIBILITY_KEYS,
  type ChecklistSort,
  type NoiseKey,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const BASES = ['START', 'END'] as const;

/* ───────── 일정판 ───────── */

export class OverviewQueryDto {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  /** 화면 상태 키 쉼표로 (QUOTING,PLANNED,...) */
  @IsOptional() @IsString() @Length(0, 200) states?: string;
}

export class CopyInfoQueryDto {
  @IsString() @Length(1, 4000) ids!: string;
}

export class PrefsDto {
  /** 바꾼 칸만 (서버가 아는 칸만 골라 저장한다) */
  @IsObject() data!: Record<string, unknown>;
}

export class BoardTradeDto {
  @IsString() @Length(1, 30) name!: string;
  @IsOptional() @IsString() @Length(0, 10) short?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @Length(1, 30, { each: true })
  words?: string[];
  @IsOptional() @IsString() @Length(0, 100) hint?: string;
  @IsOptional() @IsBoolean() off?: boolean;
  @IsOptional() @IsBoolean() custom?: boolean;
  @IsOptional() @IsIn(NOISE_KEYS) noise?: NoiseKey;
}

export class TradesDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BoardTradeDto)
  trades!: BoardTradeDto[];
}

/** 색 설정. 칸이 많아 통째로 받고 서버(cleanColors)가 다듬는다 */
export class ColorsDto {
  @IsOptional() @IsString() style?: string;
  @IsOptional() @IsString() text?: string;
  @IsOptional() @IsObject() axes?: Record<string, unknown>;
  @IsOptional() @IsString() quoting?: string;
  @IsOptional() @IsString() planned?: string;
  @IsOptional() @IsObject() trades?: Record<string, unknown>;
  @IsOptional() @IsObject() users?: Record<string, unknown>;
  @IsOptional() @IsInt() office?: number;
  @IsOptional() @IsInt() pay?: number;
  @IsOptional() @IsInt() as?: number;
  /** 현장 id → 색 번호 (null 이면 자동). 바꾼 현장만 */
  @IsOptional() @IsObject() projects?: Record<string, number | null>;
}

export class CopyDto {
  @IsString() @Length(0, 500) greeting!: string;
  @IsString() @Length(0, 500) closing!: string;
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) items!: string[];
}

export class NoticeDto {
  @IsString() @Length(0, 1000) greeting!: string;
  @IsOptional() @IsObject() noise?: Record<string, NoiseKey>;
}

/* ───────── 현장 일정 (ScheduleTask + 일정판 칸) ───────── */

export class TaskFieldsDto {
  @IsOptional() @IsString() @Length(1, 100) name?: string;
  @IsOptional() @IsString() @Length(1, 30) trade?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
  @IsOptional() @Nullable() @Matches(HHMM) startTime?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) memo?: string | null;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional() @IsBoolean() confirmed?: boolean;
  @IsOptional() @IsBoolean() tentative?: boolean;
  @IsOptional() @IsBoolean() hideFromClient?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  vendorIds?: string[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  userIds?: string[];
}

export class TaskPatchDto extends TaskFieldsDto {
  /** 끝나는 날이 움직인 만큼 뒤 공정(아직 안 끝난)도 민다 */
  @IsOptional() @IsBoolean() shiftFollowing?: boolean;
}

export class TaskItemDto extends TaskFieldsDto {
  @IsOptional() @IsString() id?: string;
}

export class TaskItemsDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => TaskItemDto)
  items!: TaskItemDto[];
}

/* ───────── 체크리스트 ───────── */

export class ChecklistQueryDto {
  @IsOptional() @IsString() projectId?: string;
}

/** 항목 칸. 마감은 dueTaskId(연동) 또는 dueDate(고정) 중 하나 — dueTaskId 를 보내면 연동, dueDate 를 보내면 연동이 풀린다 */
export class CheckFieldsDto {
  @IsOptional() @IsString() @Length(1, 200) text?: string;
  @IsOptional() @Nullable() @IsString() @Length(1, 30) trade?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  assigneeIds?: string[];
  @IsOptional() @Nullable() @IsDateString() dueDate?: string | null;
  @IsOptional() @Nullable() @IsDateString() startDate?: string | null;
  @IsOptional() @Nullable() @Matches(HHMM) dueTime?: string | null;
  @IsOptional() @Nullable() @IsString() dueTaskId?: string | null;
  @IsOptional() @IsInt() @Min(-365) @Max(365) dueOffset?: number;
  @IsOptional() @IsIn(BASES) dueBase?: 'START' | 'END';
}

export class CheckCreateDto extends CheckFieldsDto {
  @IsString() projectId!: string;
}

export class CheckPatchDto extends CheckFieldsDto {
  @IsOptional() @IsBoolean() done?: boolean;
}

export class CheckSortDto {
  @IsString() projectId!: string;
  @IsIn(Object.keys(CHECKLIST_SORTS)) mode!: ChecklistSort;
}

export class CheckReorderDto {
  @IsString() projectId!: string;
  @IsArray() @ArrayMaxSize(2000) @IsString({ each: true }) ids!: string[];
}

export class ProjectOnlyDto {
  @IsString() projectId!: string;
}

export class FromStoreDto {
  @IsString() projectId!: string;
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  templateIds!: string[];
}

export class IdsDto {
  @IsArray() @ArrayMaxSize(2000) @IsString({ each: true }) ids!: string[];
}

export class TemplateCreateDto {
  @IsString() @Length(1, 30) trade!: string;
  @IsString() @Length(1, 200) text!: string;
  @IsOptional() @Nullable() @IsInt() @Min(-365) @Max(365) offset?:
    number | null;
  @IsOptional() @IsIn(BASES) base?: 'START' | 'END';
}

export class TemplatePatchDto {
  @IsOptional() @IsString() @Length(1, 200) text?: string;
  @IsOptional() @Nullable() @IsInt() @Min(-365) @Max(365) offset?:
    number | null;
  @IsOptional() @IsIn(BASES) base?: 'START' | 'END';
  @IsOptional() @Nullable() @IsString() @Length(1, 40) setName?: string | null;
}

export class TemplateSetDto {
  @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[];
  @Nullable() @IsString() @Length(1, 40) setName!: string | null;
}

/* ───────── 사무실 할 일 화면에서 고치는 체크리스트 (office/checks) ───────── */

export class OfficeCheckPatchDto {
  @IsOptional() @IsString() @Length(1, 200) title?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 2000) detail?: string | null;
  @IsOptional() @Nullable() @IsDateString() startDate?: string | null;
  /** 보내면 공정 연동이 풀리고 이 날짜로 고정된다 */
  @IsOptional() @Nullable() @IsDateString() dueDate?: string | null;
  @IsOptional() @Nullable() @Matches(HHMM) dueTime?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  assigneeIds?: string[];
  @IsOptional() @Nullable() @IsString() @Length(0, 20) tag?: string | null;
  @IsOptional() @IsIn(TODO_VISIBILITY_KEYS) visibility?: string;
  @IsOptional() @IsBoolean() important?: boolean;
  @IsOptional() @IsBoolean() done?: boolean;
}

export class DoneDto {
  @IsOptional() @IsBoolean() done?: boolean;
}
