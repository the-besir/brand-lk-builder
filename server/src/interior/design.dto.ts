import {
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { DESIGN_PRESET_KEYS, type DesignPreset } from '@the-besir/shared';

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

export class DesignToEstimateDto {
  /** 없으면 새 버전을 만든다 */
  @IsOptional() @IsString() estimateId?: string;
}
