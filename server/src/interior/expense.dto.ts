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
  EXPENSE_FILE_KINDS,
  EXPENSE_STATUS_KEYS,
  PAYMENT_METHODS,
  RECEIPT_STATE_KEYS,
  type ReceiptStateKey,
  VENDOR_PAY_TERM_KEYS,
  type ExpenseStatusKey,
} from '@the-besir/shared';

/** null 을 보내면 값을 지운다 */
const Nullable = () => ValidateIf((_, v) => v !== null);

export class CreateVendorDto {
  @IsString() @Length(1, 60) name!: string;
  @IsString() @Length(1, 30) trade!: string;
  @IsOptional() @IsString() @Length(0, 30) contactName?: string;
  @IsOptional() @IsString() @Length(0, 20) phone?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number;
  /** "은행 계좌번호 예금주" 한 줄. 원가 열람 권한이 있을 때만 저장된다 */
  @IsOptional() @IsString() @Length(0, 100) bankAccount?: string;
  @IsOptional() @IsString() @Length(0, 1000) memo?: string;
  /** 결제 조건 (VENDOR_PAY_TERMS) */
  @IsOptional()
  @IsIn(VENDOR_PAY_TERM_KEYS, { message: '결제 조건이 맞지 않아요.' })
  payTerm?: string;
}

export class UpdateVendorDto {
  @IsOptional() @IsString() @Length(1, 60) name?: string;
  @IsOptional() @IsString() @Length(1, 30) trade?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) contactName?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) phone?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number;
  @IsOptional() @Nullable() @IsString() @Length(0, 100) bankAccount?:
    string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) memo?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional()
  @Nullable()
  @IsIn(VENDOR_PAY_TERM_KEYS, { message: '결제 조건이 맞지 않아요.' })
  payTerm?: string | null;
}

export class ExpenseFileInputDto {
  @IsString() fileId!: string;
  @IsOptional() @IsIn(EXPENSE_FILE_KINDS) kind?: string;
}

export class CreateExpenseDto {
  @IsString() projectId!: string;
  @IsOptional() @IsDateString() date?: string;
  @IsString() @Length(1, 30) trade!: string;
  @IsOptional() @IsString() vendorId?: string;
  @IsString() @Length(1, 100) item!: string;
  @IsInt() @Min(0) @Max(2_000_000_000) amount!: number;
  @IsOptional() @IsIn(EXPENSE_STATUS_KEYS) status?: ExpenseStatusKey;
  @IsOptional() @IsDateString() needBy?: string;
  @IsOptional() @IsString() @Length(0, 1000) memo?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ExpenseFileInputDto)
  files?: ExpenseFileInputDto[];
}

export class UpdateExpenseDto {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsString() @Length(1, 30) trade?: string;
  @IsOptional() @Nullable() @IsString() vendorId?: string | null;
  @IsOptional() @IsString() @Length(1, 100) item?: string;
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) amount?: number;
  @IsOptional() @IsIn(EXPENSE_STATUS_KEYS) status?: ExpenseStatusKey;
  @IsOptional() @Nullable() @IsDateString() needBy?: string | null;
  /** 결제 완료로 바꿀 때 (없으면 오늘) */
  @IsOptional() @IsDateString() paidAt?: string;
  @IsOptional() @Nullable() @IsIn(PAYMENT_METHODS) method?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 1000) memo?: string | null;
  /** 지급 예정일 직접 정하기 (null 이면 업체 결제 조건대로) */
  @IsOptional() @Nullable() @IsDateString() payDue?: string | null;
}

/** 여러 건 한꺼번에 지급 완료 */
export class PayExpensesDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  ids!: string[];
  /** 지급일 (없으면 오늘) */
  @IsOptional() @IsDateString() paidAt?: string;
  @IsOptional() @IsIn(PAYMENT_METHODS) method?: string;
}

export class AddExpenseFilesDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ExpenseFileInputDto)
  files!: ExpenseFileInputDto[];
}

/** 견적으로 발주 만들기: 공종 · 업체 하나당 발주 요청 하나 */
export class OrderGroupDto {
  @IsString() @Length(1, 30) trade!: string;
  @IsArray()
  @ArrayMaxSize(300)
  @IsString({ each: true })
  refs!: string[];
  @IsOptional() @IsString() vendorId?: string;
  @IsOptional() @IsDateString() needBy?: string;
  @IsOptional() @IsString() @Length(0, 1000) memo?: string;
  /** 금액을 직접 정할 때 (원가 열람 권한만, 없으면 견적 원가 × 1.1) */
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) amount?: number;
}

export class CreateOrdersDto {
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => OrderGroupDto)
  groups!: OrderGroupDto[];
}

/** 입고 확인 한 줄: 정상으로 받은 수량과 문제 */
export class ReceiveLineDto {
  @IsString() @Length(1, 80) ref!: string;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(1_000_000) qty!: number;
  @IsIn(RECEIPT_STATE_KEYS, { message: '입고 상태가 맞지 않아요.' })
  state!: ReceiptStateKey;
  @IsOptional() @IsString() @Length(0, 200) note?: string;
}

export class ReceiveDto {
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => ReceiveLineDto)
  lines!: ReceiveLineDto[];
  @IsOptional() @IsString() @Length(0, 1000) note?: string;
  /** 입고 사진 · 거래명세서 */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ExpenseFileInputDto)
  files?: ExpenseFileInputDto[];
}

export class ResolveReceiptDto {
  /** 모자란 수량으로 재요청 만들기 (금액 0원) */
  @IsBoolean() reorder!: boolean;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}
