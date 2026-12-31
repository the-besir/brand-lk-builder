import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import {
  DESIGN_MAX_SHOTS,
  DESIGN_PRESET_KEYS,
  DESIGN_RENDER_STYLE_KEYS,
  type DesignPreset,
  type DesignRenderStyle,
} from '@the-besir/shared';

export class CreateDesignDto {
  @IsString() leadId!: string;
  @IsOptional() @IsString() @Length(1, 40) name?: string;
  @IsOptional() @IsIn(DESIGN_PRESET_KEYS) preset?: DesignPreset;
  @IsOptional() @IsString() copyFrom?: string;
}

/** 평면은 서버가 cleanDesign 으로 다듬는다(개수 · 크기 · 색) */
export class SaveDesignDto {
  @IsOptional() @IsString() @Length(1, 40) name?: string;
  @IsOptional() @IsObject() data?: unknown;
  @IsOptional() @IsBoolean() shared?: boolean;
}

export class DesignShotDto {
  @IsString() fileId!: string;
  @IsOptional() @IsString() @Length(0, 60) caption?: string;
}

export class DesignPanoDto {
  @IsString() fileId!: string;
  @IsString() @Length(1, 60) roomId!: string;
  /** 눈 자리 (평면 mm) */
  @IsInt() @Min(-100000) @Max(100000) x!: number;
  @IsInt() @Min(-100000) @Max(100000) y!: number;
  /** 구울 때의 시안 지문 */
  @IsString() @Length(1, 40) hash!: string;
}

export class DesignToEstimateDto {
  /** 없으면 새 버전을 만든다 */
  @IsOptional() @IsString() estimateId?: string;
}

export class DesignRenderDto {
  /** 다시 그릴 3D 캡처 */
  @IsString() shotId!: string;
  @IsIn(DESIGN_RENDER_STYLE_KEYS) style!: DesignRenderStyle;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

/** 여러 캡처를 한 번에 실사화 (같은 분위기 · 메모) */
export class DesignRenderManyDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(DESIGN_MAX_SHOTS)
  @IsString({ each: true })
  shotIds!: string[];
  @IsIn(DESIGN_RENDER_STYLE_KEYS) style!: DesignRenderStyle;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class DesignLandDto {
  @IsOptional() @IsString() @Length(1, 60) query?: string;
  @IsOptional() @IsString() @Length(1, 12) complexNo?: string;
  /** 기억해 둔 결과를 쓰지 않고 네이버에서 새로 찾는다 */
  @IsOptional() @IsBoolean() fresh?: boolean;
}

export class DesignFromPlanDto {
  @IsString() leadId!: string;
  /** 네이버 부동산 평면도 그림 주소 (pstatic.net) */
  @IsOptional() @IsString() @Length(10, 500) planUrl?: string;
  /** 또는 직접 올린 평면도 사진 (files/upload/design) */
  @IsOptional() @IsString() fileId?: string;
  /** 시안 이름에 붙일 말 (예: 래미안 84A) */
  @IsOptional() @IsString() @Length(0, 30) label?: string;
  @IsOptional() @IsNumber() @Min(10) @Max(400) exclusiveM2?: number;
  @IsOptional() @IsString() @Length(0, 60) complex?: string;
  @IsOptional() @IsString() @Length(0, 120) address?: string;
  /** 기억해 둔 읽은 결과를 쓰지 않고 Claude 가 새로 읽는다 */
  @IsOptional() @IsBoolean() fresh?: boolean;
}
