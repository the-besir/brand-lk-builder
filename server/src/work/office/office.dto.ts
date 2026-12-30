import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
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
import { Type } from 'class-transformer';
import {
  ALERT_GROUPS,
  LEAVE_BASIS_KEYS,
  OFFICE_ALARM_KEYS,
  OFFICE_REPEAT_KEYS,
  TODO_VISIBILITY_KEYS,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/* ───────── 일정 ───────── */

export class CalendarQueryDto {
  @IsDateString() from!: string;
  @IsDateString() to!: string;
}

export class EventSaveDto {
  @IsOptional() @IsString() @Length(1, 80) title?: string;
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @Nullable() @IsDateString() endDate?: string | null;
  @IsOptional()
  @Nullable()
  @Matches(TIME, { message: '시간은 14:30 처럼 적어 주세요.' })
  time?: string | null;
  @IsOptional() @Nullable() @IsIn(OFFICE_ALARM_KEYS) alarm?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  assigneeIds?: string[];
  @IsOptional() @IsBoolean() allStaff?: boolean;
  @IsOptional() @Nullable() @IsString() @Length(1, 20) tag?: string | null;
  @IsOptional() @Nullable() @IsNumber() @Min(0) @Max(1) leaveDays?:
    number | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 2000) memo?: string | null;
  @IsOptional() @Nullable() @IsString() projectId?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) place?: string | null;
  @IsOptional() @Nullable() @IsIn(OFFICE_REPEAT_KEYS) repeat?: string | null;
  @IsOptional() @Nullable() @IsDateString() repeatUntil?: string | null;
  @IsOptional() @IsBoolean() isPrivate?: boolean;
}

/* ───────── 할 일 ───────── */

export class TodoSaveDto {
  @IsOptional() @IsString() @Length(1, 120) title?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 2000) detail?: string | null;
  @IsOptional() @Nullable() @IsDateString() startDate?: string | null;
  @IsOptional() @Nullable() @IsDateString() dueDate?: string | null;
  @IsOptional()
  @Nullable()
  @Matches(TIME, { message: '마감 시간은 18:00 처럼 적어 주세요.' })
  dueTime?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  assigneeIds?: string[];
  @IsOptional() @Nullable() @IsString() @Length(1, 20) tag?: string | null;
  @IsOptional() @IsIn(TODO_VISIBILITY_KEYS) visibility?: string;
  @IsOptional() @IsBoolean() important?: boolean;
  @IsOptional() @IsBoolean() done?: boolean;
  /** 현장을 고르면 현장 체크리스트 항목이 된다 */
  @IsOptional() @Nullable() @IsString() projectId?: string | null;
}

/* ───────── 연차 ───────── */

export class LeaveQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;
}

export class LeaveGrantDto {
  @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year!: number;
  /** null 이면 기준대로 되돌린다 */
  @Nullable() @IsNumber() @Min(0) @Max(60) days!: number | null;
  @IsOptional() @Nullable() @IsDateString() joinedOn?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) memo?: string | null;
}

export class LeaveBasisDto {
  @IsIn(LEAVE_BASIS_KEYS) basis!: string;
}

/* ───────── 현장일지 · 드라이브 ───────── */

export class LogsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
  @IsOptional() @IsString() projectId?: string;
}

export class SharedDto {
  @IsBoolean() shared!: boolean;
}

/* ───────── 회사 메모 폴더 ───────── */

export class MemoFolderDto {
  @IsString() @Length(1, 30) name!: string;
  /** 이름 바꾸기면 원래 이름 */
  @IsOptional() @IsString() @Length(1, 30) from?: string;
}

export class MemoFolderRemoveDto {
  @IsString() @Length(1, 30) name!: string;
}

/* ───────── 회사 드라이브 ───────── */

export const COMPANY_ACTIONS = [
  'add',
  'rename',
  'lock',
  'up',
  'down',
  'remove',
  'trash',
  'restore',
  'move',
  'purge',
] as const;

export class CompanyActionDto {
  @IsIn(COMPANY_ACTIONS) action!: (typeof COMPANY_ACTIONS)[number];
  /** add 는 부모 폴더 id ('' 맨 위). 나머지는 폴더나 파일 id */
  @IsString() @Length(0, 60) id!: string;
  @IsOptional() @IsString() @Length(0, 120) value?: string;
}

export class CompanyUploadQueryDto {
  @IsString() @Length(1, 60) folder!: string;
  @IsString() @Length(1, 200) name!: string;
}

/* ───────── 직원 승인 요청 ───────── */

export const REQUEST_KINDS = ['leave', 'purchase', 'issue'] as const;

export class StaffRequestDto {
  @IsIn(REQUEST_KINDS) kind!: (typeof REQUEST_KINDS)[number];
  @IsDateString() date!: string;
  @IsString() @Length(1, 80) item!: string;
  @IsOptional() @IsInt() @Min(1) @Max(2_000_000_000) amount?: number;
  @IsOptional() @IsIn([1, 0.5, 0.25]) days?: number;
}

/* ───────── 알림 설정 ───────── */

const GROUP_KEYS = ALERT_GROUPS.map((g) => g.key);

export class AlertDetailDto {
  @IsOptional() @Matches(TIME) briefTime?: string;
  @IsOptional()
  @IsArray()
  @IsIn(GROUP_KEYS, { each: true })
  short?: string[];
  @IsOptional() @IsIn(['NOW', 'MORNING']) scheduleWhen?: string;
  @IsOptional() @IsIn(['ASK', 'ON', 'LATER']) phone?: string;
}

export class AlertPrefsDto {
  @IsOptional()
  @IsArray()
  @IsIn(GROUP_KEYS, { each: true })
  off?: string[];
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => AlertDetailDto)
  detail?: AlertDetailDto;
}

export class RequestDecisionDto {
  @IsBoolean() approved!: boolean;
  @IsOptional() @IsString() @Length(0, 500) reason?: string;
}
