import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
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
  INCOME_EVIDENCE,
  INCOME_METHODS,
  INCOME_VAT,
  SETTLE_OVER_TAGS,
  SPEND_DEDUCT_KEYS,
  SPEND_EVERY_KEYS,
  SPEND_VAT_KEYS,
} from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);
const MAX = 2_000_000_000;

export class SpendLineDto {
  @IsString() @Length(0, 120) name!: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 120) spec?: string | null;
  @IsNumber() @Min(0) @Max(1_000_000) qty!: number;
  @IsString() @Length(0, 10) unit!: string;
  @IsInt() @Min(0) @Max(MAX) cost!: number;
}

export class SpendWorkerDto {
  @IsString() @Length(1, 40) name!: string;
  @IsOptional() @IsString() @Length(0, 120) account?: string;
  @IsNumber() @Min(0) @Max(366) days!: number;
  @IsInt() @Min(0) @Max(10_000_000) rate!: number;
  @IsInt() @Min(0) @Max(1_000_000) meal!: number;
  @IsInt() @Min(0) @Max(1_000_000) fare!: number;
}

export class SpendFileDto {
  @IsString() @Length(1, 60) fileId!: string;
  @IsOptional() @IsString() @Length(0, 20) kind?: string;
}

/** 지출 한 줄 (새로 적기 · 고치기 · 엑셀 한 줄). 고치기는 보낸 칸만 바꾼다 */
export class SpendSaveDto {
  @IsOptional() @IsString() @Length(0, 20) kind?: string;
  @IsOptional() @IsBoolean() company?: boolean;
  @IsOptional() @Nullable() @IsString() @Length(1, 60) projectId?:
    string | null;
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @Nullable() @IsDateString() usedOn?: string | null;
  @IsOptional() @Nullable() @IsDateString() payDue?: string | null;
  @IsOptional() @IsString() @Length(0, 40) trade?: string;
  @IsOptional() @Nullable() @IsString() @Length(1, 60) vendorId?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 60) payeeName?:
    string | null;
  @IsOptional() @IsIn(['PARTNER', 'SUPPLIER']) registerAs?:
    'PARTNER' | 'SUPPLIER';
  @IsOptional() @Nullable() @IsString() @Length(0, 120) account?: string | null;
  @IsOptional() @IsString() @Length(0, 200) item?: string;
  @IsOptional() @IsInt() @Min(0) @Max(MAX) amount?: number;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) method?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) cardAlias?:
    string | null;
  @IsOptional() @Nullable() @IsIn(SPEND_VAT_KEYS) vatType?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) memo?: string | null;
  @IsOptional() @IsBoolean() refund?: boolean;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(MAX) points?: number | null;
  @IsOptional() @IsBoolean() invoiceOn?: boolean;
  @IsOptional() @IsBoolean() isPrivate?: boolean;
  @IsOptional() @IsBoolean() paid?: boolean;
  @IsOptional() @Nullable() @IsIn(SPEND_DEDUCT_KEYS) deduct?: string | null;
  @IsOptional() @IsBoolean() bear?: boolean;
  @IsOptional() @IsBoolean() remember?: boolean;
  @IsOptional() @IsString() @Length(0, 20) src?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SpendLineDto)
  lines?: SpendLineDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SpendWorkerDto)
  workers?: SpendWorkerDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SpendFileDto)
  files?: SpendFileDto[];
}

export class SpendRoundDto {
  @IsString() @Length(1, 20) label!: string;
  @IsDateString() date!: string;
  @IsInt() @Min(0) @Max(MAX) amount!: number;
  @IsOptional() @IsString() @Length(0, 200) memo?: string;
}

export class SpendSplitDto {
  @IsArray()
  @ArrayMaxSize(24)
  @ValidateNested({ each: true })
  @Type(() => SpendRoundDto)
  rounds!: SpendRoundDto[];
}

export class SpendMultiRowDto {
  @IsOptional() @Nullable() @IsString() @Length(1, 60) projectId?:
    string | null;
  @IsOptional() @IsBoolean() company?: boolean;
  @IsOptional() @IsString() @Length(0, 40) trade?: string;
  @IsInt() @Min(0) @Max(MAX) amount!: number;
  @IsOptional() @IsString() @Length(0, 200) item?: string;
  @IsOptional() @IsBoolean() isPrivate?: boolean;
}

/** 나눠서 등록: 여러 현장 줄(rows) 또는 회차(rounds) */
export class SpendBulkDto {
  @ValidateNested() @Type(() => SpendSaveDto) common!: SpendSaveDto;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SpendMultiRowDto)
  rows?: SpendMultiRowDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(24)
  @ValidateNested({ each: true })
  @Type(() => SpendRoundDto)
  rounds?: SpendRoundDto[];
}

export class SpendFilesDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SpendFileDto)
  files!: SpendFileDto[];
}

export class SpendPaidDto {
  @IsArray() @ArrayMaxSize(300) @IsString({ each: true }) ids!: string[];
  @IsBoolean() paid!: boolean;
}

export class SpendImportDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SpendSaveDto)
  rows!: SpendSaveDto[];
  @IsOptional() @IsBoolean() check?: boolean;
  @IsOptional() @IsBoolean() keepDup?: boolean;
}

export class SpendProjectDto {
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsString() @Length(0, 40) customerName?: string;
}

export class SpendReceiptDto {
  @IsOptional() @IsString() @Length(0, 200) name?: string;
}

export class SpendTradesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  trades!: string[];
}

export class SpendCardDto {
  @IsOptional() @IsString() @Length(1, 60) id?: string;
  @IsString() @Length(1, 20) label!: string;
  @IsBoolean() active!: boolean;
  @IsBoolean() isDefault!: boolean;
}
export class SpendCardsDto {
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => SpendCardDto)
  cards!: SpendCardDto[];
}

export class SpendOptsDto {
  @IsOptional() @IsBoolean() paySchedule?: boolean;
  @IsOptional() @IsBoolean() invoice?: boolean;
}

export class SpendRecurringDto {
  @IsString() @Length(1, 200) item!: string;
  @IsInt() @Min(1) @Max(MAX) amount!: number;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) method?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) cardAlias?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(1, 60) vendorId?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 60) payeeName?:
    string | null;
  @IsDateString() startOn!: string;
  @IsIn(SPEND_EVERY_KEYS) every!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(24) months?: number;
  @IsOptional() @Nullable() @IsDateString() endOn?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class SpendAliasDto {
  @IsString() @Length(1, 120) from!: string;
  @IsString() @Length(1, 120) to!: string;
}

export class SpendIncomeDto {
  @IsDateString() date!: string;
  @IsString() @Length(1, 30) cat!: string;
  @IsInt() @Min(1) @Max(MAX) amount!: number;
  @IsOptional() @IsIn(INCOME_METHODS) method?: string;
  @IsOptional() @IsIn(INCOME_VAT) vat?: string;
  @IsOptional() @IsIn(INCOME_EVIDENCE) evidence?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) memo?: string | null;
  @IsOptional() @IsBoolean() issued?: boolean;
  @IsOptional() @IsBoolean() received?: boolean;
}

export class SpendRoundToggleDto {
  @IsOptional() @IsInt() @Min(0) @Max(MAX) amount?: number;
  @IsOptional() @IsString() @Length(1, 60) cancelPaymentId?: string;
}

export class SpendIncomeCatDto {
  @IsString() @Length(1, 30) name!: string;
  @IsBoolean() active!: boolean;
  @IsOptional() @IsString() @Length(0, 30) was?: string;
}
export class SpendIncomeCatsDto {
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => SpendIncomeCatDto)
  cats!: SpendIncomeCatDto[];
}

export class SettlePlanDto {
  @IsString() @Length(1, 40) trade!: string;
  @IsOptional() @Nullable() @IsInt() @Min(0) @Max(MAX) amount?: number | null;
}

export class SettleNoteDto {
  @IsString() @Length(1, 40) trade!: string;
  @IsOptional() @IsString() @Length(0, 500) text?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsIn(SETTLE_OVER_TAGS, { each: true })
  tags?: string[];
}
