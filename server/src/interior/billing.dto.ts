import {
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
} from 'class-validator';
import {
  DUE_RULE,
  PAYMENT_METHODS,
  SALES_EVIDENCE_KEYS,
} from '@the-besir/shared';

const RULES = Object.keys(DUE_RULE);
/** null 을 보내면 값을 지운다 */
const Nullable = () => ValidateIf((_, v) => v !== null);

export class CreateMilestoneDto {
  @IsString() @Length(1, 30) label!: string;
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  ratio?: number;
  @IsOptional() @IsInt() @Min(0) amount?: number;
  @IsOptional() @IsDateString() dueDate?: string;
  @IsOptional() @IsIn(RULES) dueRule?: string;
  @IsOptional() @IsString() @Length(0, 200) memo?: string;
}

export class UpdateMilestoneDto {
  @IsOptional() @IsString() @Length(1, 30) label?: string;
  @IsOptional()
  @Nullable()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  ratio?: number | null;
  @IsOptional() @IsInt() @Min(0) amount?: number;
  @IsOptional() @Nullable() @IsDateString() dueDate?: string | null;
  @IsOptional() @Nullable() @IsIn(RULES) dueRule?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) memo?: string | null;
}

export class CreatePaymentDto {
  @IsOptional() @IsString() milestoneId?: string;
  @IsInt() @Min(1) amount!: number;
  @IsDateString() paidAt!: string;
  @IsOptional() @IsIn(PAYMENT_METHODS) method?: string;
  @IsOptional() @IsString() @Length(0, 200) memo?: string;
  /** 매출 증빙 (세금계산서 · 현금영수증 · 카드 · 발행 안 함) */
  @IsOptional()
  @IsIn(SALES_EVIDENCE_KEYS, { message: '증빙 종류가 맞지 않아요.' })
  evidence?: string;
}
