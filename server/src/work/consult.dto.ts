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
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  AS_BEARERS,
  AS_FAULTS,
  ASK_STATUS_KEYS,
  CONSULT_KIND_KEYS,
  type AskStatus,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);

/* ───────── 상담 ───────── */

export class ConsultLogDto {
  @IsOptional() @IsString() @Length(0, 5000) content?: string;
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsIn(CONSULT_KIND_KEYS) kind?: string;
  @IsOptional() @IsString() @Length(0, 40) who?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tags?: string[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  fileIds?: string[];
  @IsOptional() @IsBoolean() confirmed?: boolean;
  @IsOptional() @IsBoolean() open?: boolean;
  @IsOptional() @Nullable() @IsString() @Length(0, 3000) openText?:
    string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  openFileIds?: string[];
}

export class TodoDto {
  @IsOptional() @IsString() @Length(1, 300) text?: string;
  @IsOptional() @Nullable() @IsDateString() date?: string | null;
  @IsOptional() @IsBoolean() done?: boolean;
}

export class QuoteMemoDto {
  @IsString() @Length(1, 40) id!: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 40) trade!: string | null;
  @IsString() @Length(1, 1000) text!: string;
  @IsString() @Length(0, 40) at!: string;
  @IsString() @Length(0, 40) by!: string;
}

export class QuoteDto {
  @IsArray()
  @ArrayMaxSize(60)
  @IsString({ each: true })
  checked!: string[];
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => QuoteMemoDto)
  memos!: QuoteMemoDto[];
}

/* ───────── 출근부 ───────── */

export class LaborQueryDto {
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month?: string;
}

export class LaborPutDto {
  @IsDateString() date!: string;
  @IsOptional() @IsString() workerId?: string;
  @IsOptional() @IsString() @Length(1, 30) name?: string;
  @IsOptional() @IsString() @Length(0, 30) trade?: string;
  /** 이름 없이 인원만 (공종별 '이름 없음') */
  @IsOptional() @IsBoolean() unnamed?: boolean;
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(50) units!: number;
  @IsOptional() @IsString() @Length(0, 200) memo?: string;
}

export class LaborCopyDto {
  @IsDateString() date!: string;
}

/* ───────── 출퇴근 QR ───────── */

export class QrSetDto {
  @IsOptional() @IsBoolean() on?: boolean;
  @IsOptional() @IsString() @Length(0, 40) label?: string;
  @IsOptional() @IsBoolean() regenerate?: boolean;
}

export class QrRowDto {
  @IsString() id!: string;
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(2) units!: number;
}

export class QrConfirmDto {
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => QrRowDto)
  rows!: QrRowDto[];
}

export class StampDto {
  @IsString() @Length(1, 20) name!: string;
  @IsOptional() @IsString() @Length(0, 30) trade?: string;
  @IsIn(['in', 'out']) act!: 'in' | 'out';
}

/* ───────── A/S 추가 항목 ───────── */

export class AsExtrasDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids!: string[];
}

export class AsExtraDto {
  @IsOptional() @Nullable() @IsString() @Length(0, 40) space?: string | null;
  @IsOptional() @Nullable() @IsIn(AS_FAULTS) fault?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 500) faultMemo?:
    string | null;
  @IsOptional() @Nullable() @IsIn(AS_BEARERS) bearer?: string | null;
  @IsOptional() @Nullable() @IsDateString() receivedOn?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) visitTime?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 2000) memo?: string | null;
  /** 방문일. 사무실 달력이 붙으면 거기에 올린다. 지금은 받기만 한다 */
  @IsOptional() @Nullable() @IsDateString() visitDate?: string | null;
}

export class AsNoteDto {
  @IsString() @Length(1, 1000) text!: string;
}

/* ───────── 요청 체크 (캡처 → 손님 질문 · 요청 체크리스트) ───────── */

export class AskReadDto {
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  fileIds!: string[];
}

export class AskItemDto {
  @IsOptional() @IsString() @Length(0, 40) who?: string;
  @IsString() @Length(1, 300) question!: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) quote?: string | null;
  @IsOptional() @Nullable() @IsDateString() askedOn?: string | null;
  @IsOptional() @IsIn(ASK_STATUS_KEYS) status?: AskStatus;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) reply?: string | null;
  @IsOptional() @IsBoolean() open?: boolean;
}

export class AskAddDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AskItemDto)
  items!: AskItemDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  fileIds?: string[];
}

export class AskPatchDto {
  @IsOptional() @IsString() @Length(0, 40) who?: string;
  @IsOptional() @IsString() @Length(1, 300) question?: string;
  @IsOptional() @Nullable() @IsDateString() askedOn?: string | null;
  @IsOptional() @IsIn(ASK_STATUS_KEYS) status?: AskStatus;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) reply?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) memo?: string | null;
  @IsOptional() @Nullable() @IsString() managerId?: string | null;
  @IsOptional() @IsBoolean() open?: boolean;
}
