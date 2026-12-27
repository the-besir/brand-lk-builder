import { Type } from 'class-transformer';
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
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  FINISH_PART_KEYS,
  SHARE_PICK_KEYS,
  SHARE_THEME_KEYS,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);

export class IdsDto {
  @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[];
}

/* ───────── 견적 ───────── */

export class QuoteCreateDto {
  @IsOptional() @IsString() copyFrom?: string;
}
export const QUOTE_STATES = [
  'DRAFT',
  'SENT',
  'CONTRACTED',
  'REPLACED',
] as const;
export type QuoteState = (typeof QUOTE_STATES)[number];
export class QuoteStateDto {
  @IsIn(QUOTE_STATES) state!: QuoteState;
  /** 수주 확정할 때 계약 금액도 이 견적으로 바꾼다 */
  @IsOptional() @IsBoolean() applyAmount?: boolean;
}
export class QuoteLabelDto {
  @IsString() @Length(0, 30) label!: string;
}
export class PastQueryDto {
  @IsOptional() @IsString() @Length(0, 60) q?: string;
}

/* ───────── 계약 금액 · 수금 ───────── */

export class MoneyAmountDto {
  @IsInt() @Min(0) @Max(100_000_000_000) total!: number;
  /** null 이면 부가세 없는 계약 */
  @Nullable() @IsInt() @Min(0) vat!: number | null;
}
export class MoneyToggleDto {
  @IsOptional() @IsInt() @Min(0) left?: number;
}
export class MoneyPlanDto {
  @IsOptional() @IsString() @Length(0, 20) method?: string;
  @IsOptional() @IsString() @Length(0, 20) evidence?: string;
  @IsOptional() @IsBoolean() issued?: boolean;
}
export class MoneyMemoDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @Length(1, 1000) text!: string;
}
export class HideDto {
  @IsBoolean() hidden!: boolean;
}

/* ───────── 마감재 ───────── */

export class FinishGroupDto {
  @IsString() @Length(1, 40) name!: string;
  @IsIn(['MAT', 'APPL']) kind!: 'MAT' | 'APPL';
}
export class FinishGroupsDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => FinishGroupDto)
  groups!: FinishGroupDto[];
}
export class FromEstimateDto {
  @IsString() estimateId!: string;
  @IsArray() @ArrayMaxSize(1000) @IsString({ each: true }) itemIds!: string[];
  @IsIn(['space', 'trade']) by!: 'space' | 'trade';
}
export class FinishCopyDto {
  @IsArray() @ArrayMaxSize(300) @IsString({ each: true }) ids!: string[];
  @IsString() @Length(1, 40) space!: string;
  /** 붙인 사진도 같이 */
  @IsOptional() @IsBoolean() photo?: boolean;
  /** 같은 그룹 바로 아래에 복제 */
  @IsOptional() @IsBoolean() dup?: boolean;
}
export class FinishPickItemDto {
  @IsString() materialId!: string;
  @IsOptional() @Nullable() @IsNumber() @Min(0) qty?: number | null;
}
export class FinishPickDto {
  @IsString() @Length(1, 40) space!: string;
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => FinishPickItemDto)
  items!: FinishPickItemDto[];
}
export class FinishGroupActionDto {
  @IsIn(['sort', 'rename', 'remove', 'order']) action!:
    'sort' | 'rename' | 'remove' | 'order';
  @IsArray() @ArrayMaxSize(1000) @IsString({ each: true }) ids!: string[];
  @IsOptional() @IsString() @Length(1, 40) space?: string;
}
export class FinishExtraDto {
  @IsOptional() @IsString() @Length(0, 40) brand?: string;
  @IsOptional() @IsString() @Length(0, 60) model?: string;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(100_000) w?: number | null;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(100_000) d?: number | null;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(100_000) h?: number | null;
  @IsOptional() @Nullable() @IsString() photoId?: string | null;
}
export class StandardItemDto {
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @Nullable() @IsString() materialId?: string | null;
  @IsString() @Length(1, 40) category!: string;
  @IsOptional() @IsString() @Length(0, 40) trade?: string;
  @IsOptional() @IsString() @Length(0, 40) brand?: string;
  @IsOptional() @IsString() @Length(0, 120) spec?: string;
  @IsOptional() @IsString() @Length(0, 14) unit?: string;
  @IsOptional() @Nullable() @IsNumber() @Min(0) qty?: number | null;
}
export class StandardGroupDto {
  @IsString() @Length(1, 60) id!: string;
  @IsString() @Length(1, 40) name!: string;
  @IsIn(['MAT', 'APPL']) kind!: 'MAT' | 'APPL';
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => StandardItemDto)
  items!: StandardItemDto[];
}
export class StandardSaveDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => StandardGroupDto)
  groups!: StandardGroupDto[];
}

/* ───────── 발주 ───────── */

export class OrderItemDto {
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsString() @Length(0, 40) brand?: string;
  @IsOptional() @IsString() @Length(0, 160) spec?: string;
  @IsOptional() @IsString() @Length(0, 12) unit?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) qty?: number;
  @IsOptional() @IsString() @Length(0, 200) note?: string;
}
export class OrderLinesDto {
  @IsString() @Length(1, 40) trade!: string;
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  lines!: OrderItemDto[];
  /** 새 차수로 넣는다 */
  @IsOptional() @IsBoolean() fresh?: boolean;
}
export class RoundPatchDto {
  @IsOptional() @Nullable() @IsString() vendorId?: string | null;
  @IsOptional() @Nullable() @IsDateString() needBy?: string | null;
  @IsOptional() @IsInt() @Min(0) amount?: number;
  /** 이 차수 줄을 모두 이 상태로 */
  @IsOptional() @IsIn(['WAIT', 'DONE']) state?: 'WAIT' | 'DONE';
}
export class LinePatchDto {
  @IsString() @Length(1, 120) ref!: string;
  @IsIn(['patch', 'sync', 'ack', 'remove']) op!:
    'patch' | 'sync' | 'ack' | 'remove';
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @IsString() @Length(0, 40) brand?: string;
  @IsOptional() @IsString() @Length(0, 160) spec?: string;
  @IsOptional() @IsString() @Length(0, 12) unit?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) qty?: number;
  @IsOptional() @IsString() @Length(0, 200) note?: string;
  @IsOptional() @IsIn(['WAIT', 'DONE']) state?: 'WAIT' | 'DONE';
}
export class TradeQueryDto {
  @IsString() @Length(1, 40) trade!: string;
}
export class CopyConfigDto {
  @IsString() @Length(0, 500) hello!: string;
  @IsString() @Length(0, 500) bye!: string;
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) show!: string[];
}

/* ───────── 고객 페이지 (콘솔) ───────── */

export class ShareSchedDto {
  @IsIn(['list', 'cal']) view!: 'list' | 'cal';
  @IsOptional() @Nullable() @IsDateString() from?: string | null;
  @IsOptional() @Nullable() @IsDateString() to?: string | null;
}
export class ShareContactDto {
  @IsOptional() @IsString() @Length(0, 60) id?: string;
  @IsString() @Length(1, 30) name!: string;
  @IsString() @Length(0, 30) role!: string;
  @IsString() @Length(0, 20) phone!: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 300) kakao?: string | null;
}
export class ShareDateDto {
  @IsOptional() @IsString() @Length(0, 60) id?: string;
  @IsString() @Length(1, 40) label!: string;
  @IsDateString() date!: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 10) time?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) memo?: string | null;
}
export class ShareExtraDto {
  @IsOptional() @IsObject() titles?: Record<
    string,
    { title?: string; desc?: string }
  >;
  @IsOptional() @IsBoolean() badge?: boolean;
  @IsOptional() @Nullable() @IsIn(SHARE_THEME_KEYS) theme?: string | null;
  @IsOptional() @IsBoolean() newsBody?: boolean;
  @IsOptional() @IsBoolean() finishNote?: boolean;
  @IsOptional()
  @IsArray()
  @IsIn(FINISH_PART_KEYS, { each: true })
  finishParts?: string[];
  @IsOptional() @IsBoolean() asLock?: boolean;
  @IsOptional() @IsBoolean() surveyOff?: boolean;
  @IsOptional()
  @ValidateNested()
  @Type(() => ShareSchedDto)
  sched?: ShareSchedDto;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ShareContactDto)
  contacts?: ShareContactDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => ShareDateDto)
  dates?: ShareDateDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  @IsString({ each: true })
  designOrder?: string[];
  /** 색 · 제목을 새 현장의 기본으로도 저장 */
  @IsOptional() @IsBoolean() saveBase?: boolean;
}
export class ShareQuotePinDto {
  @IsString() estimateId!: string;
}
export class ShareQuoteNoteDto {
  @IsBoolean() on!: boolean;
}
export class SharePicksDto {
  @IsIn(SHARE_PICK_KEYS) kind!: string;
  @IsArray() @ArrayMaxSize(1000) @IsString({ each: true }) ids!: string[];
  @IsBoolean() on!: boolean;
}
export class ShareCommentDto {
  @IsString()
  @Length(1, 1000, { message: '의견을 1000자 안으로 적어 주세요.' })
  text!: string;
  @IsOptional() @Nullable() @IsString() logId?: string | null;
}

/* ───────── 고객 페이지 (손님) ───────── */

export class ShareNoticeDto {
  @IsBoolean() on!: boolean;
}

/* ───────── 계약 조항 · 문의 폼 ───────── */

export class TermDto {
  @IsString() @Length(0, 40) title!: string;
  @IsString() @Length(1, 1000) body!: string;
}
export class ContractTermsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => TermDto)
  terms?: TermDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  attach?: string[];
  /** 회사 기본 조항으로 되돌리기 */
  @IsOptional() @IsBoolean() reset?: boolean;
}
export class InquiryFormDto {
  @IsBoolean() open!: boolean;
  @IsString() @Length(1, 40) title!: string;
  @IsString() @Length(0, 200) sub!: string;
  @IsString() @Length(0, 300) done!: string;
  @IsObject() fields!: Record<string, string>;
}
