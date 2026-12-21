import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class LeaseDto {
  @IsString() @Length(1, 60) worker!: string;
  /** 서버가 모르는 종류(수집기가 더 새 버전)는 거절하지 않고 뺀다 */
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) kinds!: string[];
  @IsOptional() @IsInt() @Min(1) @Max(10) max?: number;
}

export class DoneDto {
  @IsString() @Length(1, 60) worker!: string;
  @IsObject() result!: Record<string, unknown>;
}

export class FailDto {
  @IsString() @Length(1, 60) worker!: string;
  @IsString() @MaxLength(1000) error!: string;
  @IsOptional() @IsBoolean() retry?: boolean;
  @IsOptional() @IsBoolean() needsLogin?: boolean;
}

export class HeartbeatDto {
  @IsString() @Length(1, 60) worker!: string;
  @IsOptional() @IsString() @MaxLength(30) version?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  profiles?: string[];
  @IsOptional() @IsString() @MaxLength(20) kind?: string;
}

export class PlaceSettingsDto {
  /** 플레이스 번호 또는 네이버 지도 · 플레이스 주소 */
  @IsString() @Length(0, 300) place!: string;
}
