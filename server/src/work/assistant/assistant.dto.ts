import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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
import { Type } from 'class-transformer';
import { TRADES } from '@the-besir/shared';

/** 질문 하나. chatId 가 없으면 새 대화 */
export class AskDto {
  @IsOptional() @IsString() @Length(1, 60) chatId?: string;
  @IsString()
  @Length(1, 2000, { message: '질문은 2000자까지 적을 수 있어요.' })
  text!: string;
  /** assistant/upload 로 올린 그림 (3장까지) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3, { message: '그림은 3장까지 붙일 수 있어요.' })
  @IsString({ each: true })
  fileIds?: string[];
  /** 지금 보고 있는 콘솔 주소 (pathname + search). 견적을 고칠 때 대상 견적을 고르는 데 쓴다 */
  @IsOptional() @IsString() @Length(0, 300) path?: string;
}

/** 제안 checklist_done 의 args (화면의 office/checks/:id/done 은 id 를 주소로 받는다) */
export class CheckDoneArgsDto {
  @IsString() @Length(1, 60) id!: string;
}

/** 붙일 그림 올리기 (AI 가 읽을 수 있는 형식만. 콘솔은 올리기 전에 JPEG 로 줄인다) */
export const ASSISTANT_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

export class AssistantUploadDto {
  @IsString() @Length(1, 200) name!: string;
  @IsIn(ASSISTANT_IMAGE_MIME, {
    message: 'jpg · png · webp 사진만 붙일 수 있어요.',
  })
  mime!: string;
  @IsInt()
  @Min(1)
  @Max(5 * 1024 * 1024, { message: '사진 하나는 5MB까지 붙일 수 있어요.' })
  size!: number;
  @IsOptional() @IsInt() width?: number;
  @IsOptional() @IsInt() height?: number;
}

/* ───────── 견적 고치기 제안의 args ───────── */

const Nullable = () => ValidateIf((_, v) => v !== null);

/** 새 줄. 단가표(priceItemId) · 마감재 라이브러리(materialId)에서 고르면 저장할 때 원가가 채워진다 */
export class EstimateNewItemDto {
  @IsString() @Length(1, 30) space!: string;
  @IsIn(TRADES, { message: '공종을 다시 골라 주세요.' }) trade!: string;
  @IsString() @Length(1, 100) name!: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 100) spec?: string | null;
  @IsString() @Length(1, 10) unit!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000) qty!: number;
  @IsInt() @Min(0) @Max(2_000_000_000) price!: number;
  /** 원가 열람 권한이 있을 때만 쓴다 (없으면 버린다) */
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) cost?: number;
  @IsOptional() @IsString() priceItemId?: string;
  @IsOptional() @IsString() materialId?: string;
}

export class EstimateItemsAddDto {
  @IsString() @Length(1, 60) estimateId!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => EstimateNewItemDto)
  items!: EstimateNewItemDto[];
}

export class EstimateItemChangeDto {
  @IsString() @Length(1, 60) itemId!: string;
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  qty?: number;
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) price?: number;
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) cost?: number;
  @IsOptional() @IsString() @Length(1, 100) name?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 100) spec?: string | null;
  @IsOptional() @IsString() @Length(1, 10) unit?: string;
  @IsOptional() @IsString() @Length(1, 30) space?: string;
}

export class EstimateItemsUpdateDto {
  @IsString() @Length(1, 60) estimateId!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => EstimateItemChangeDto)
  changes!: EstimateItemChangeDto[];
}

export class EstimateItemsRemoveDto {
  @IsString() @Length(1, 60) estimateId!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsString({ each: true })
  itemIds!: string[];
}

export class EstimateNewVersionDto {
  /** 복사해 올 견적 */
  @IsString() @Length(1, 60) estimateId!: string;
  @IsOptional() @IsString() @Length(1, 80) title?: string;
}

/**
 * 견적 고치기 한 장: 줄 빼기 · 고치기 · 추가와 머리 정보(할인율 · 비고 · 제목 · 상태)를 한 카드로.
 * 하나 이상은 바뀌어야 한다 (prepare 에서 본다). 상태는 작성중 · 발송만 ('계약'은 계약 전환에서)
 */
export class EstimateEditDto {
  @IsString() @Length(1, 60) estimateId!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => EstimateNewItemDto)
  add?: EstimateNewItemDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => EstimateItemChangeDto)
  update?: EstimateItemChangeDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  remove?: string[];
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  discountPct?: number;
  @IsOptional() @Nullable() @IsString() @Length(0, 2000) memo?: string | null;
  @IsOptional() @IsString() @Length(1, 80) title?: string;
  @IsOptional()
  @IsIn(['DRAFT', 'SENT'], {
    message:
      "상태는 작성중 · 발송만 바꿀 수 있어요. '계약'은 계약 전환에서 해요.",
  })
  status?: 'DRAFT' | 'SENT';
}
