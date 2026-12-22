import { PURCHASE_EVIDENCE_KEYS, SALES_EVIDENCE_KEYS } from '@the-besir/shared';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  Length,
  ValidateIf,
} from 'class-validator';

export class SalesEvidenceDto {
  /** null 이면 '발행 필요'로 되돌린다 */
  @ValidateIf((_, v) => v !== null)
  @IsIn(SALES_EVIDENCE_KEYS, { message: '증빙 종류가 맞지 않아요.' })
  evidence!: string | null;
  /** 승인번호 · 계산서 번호 */
  @IsOptional() @IsString() @Length(0, 40) evidenceNo?: string;
  @IsOptional() @IsDateString() evidenceOn?: string;
}

export class PurchaseEvidenceDto {
  @ValidateIf((_, v) => v !== null)
  @IsIn(PURCHASE_EVIDENCE_KEYS, { message: '증빙 종류가 맞지 않아요.' })
  evidence!: string | null;
}
