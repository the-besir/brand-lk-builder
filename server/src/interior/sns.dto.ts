import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { SNS_CHANNEL_KEYS } from '@the-besir/shared';

/** 게시물 사진 · 영상 하나: 새로 올린 파일(fileId) 또는 현장 사진(photoId) */
export class SnsMediaInputDto {
  @IsOptional() @IsString() fileId?: string;
  @IsOptional() @IsString() photoId?: string;
}

export class CreateSnsPostDto {
  @IsOptional() @IsString() projectId?: string;
  @IsOptional() @IsString() @MaxLength(500) memo?: string;
  /** 스토리만 올릴 때는 비어도 된다 */
  @IsString() @MaxLength(2200) caption!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  hashtags?: string[];
  @IsArray()
  @ArrayMinSize(1, { message: '사진이나 영상을 한 개 이상 넣어 주세요.' })
  @ArrayMaxSize(10, { message: '사진 · 영상은 10개까지예요.' })
  @ValidateNested({ each: true })
  @Type(() => SnsMediaInputDto)
  media!: SnsMediaInputDto[];
  @IsArray()
  @ArrayMinSize(1, { message: '올릴 곳을 골라 주세요.' })
  @IsIn(SNS_CHANNEL_KEYS, { each: true })
  channels!: string[];
  /** 예약 시각. 없으면 바로 올린다 */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() scheduledAt?:
    string | null;
  /** 올리지 않고 임시 저장 */
  @IsOptional() draft?: boolean;
}

export class UpdateSnsPostDto {
  @IsOptional() @IsString() @MaxLength(500) memo?: string;
  @IsOptional() @IsString() @MaxLength(2200) caption?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  hashtags?: string[];
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SnsMediaInputDto)
  media?: SnsMediaInputDto[];
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(SNS_CHANNEL_KEYS, { each: true })
  channels?: string[];
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() scheduledAt?:
    string | null;
  @IsOptional() draft?: boolean;
}

/** 게시물 해시태그 (인스타는 5개까지). 작성 창에서 넣고 빼면 바로 저장 */
export class SnsTagsDto {
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags!: string[];
}

/** AI 캡션 3안 */
export class SnsCaptionsDto {
  @IsString() @MaxLength(500) memo!: string;
  @IsOptional() @IsString() projectId?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  photoIds?: string[];
  /** 직접 올린 사진 · 영상 (영상은 AI 가 보지 않는다) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  fileIds?: string[];
  @IsArray() @IsIn(SNS_CHANNEL_KEYS, { each: true }) channels!: string[];
  /** AI 초안: 한 안만 (게시물 이름 · 캡션 · 해시태그) */
  @IsOptional() @IsBoolean() one?: boolean;
}

export class SnsReplyDto {
  @IsString() @Length(1, 2000) body!: string;
}

/** 댓글 답글 설정: 말투 · 자동 답글 (기본 꺼짐) */
export class SnsReplySettingsDto {
  /** 예전 전체 스위치: 인스타 · 스레드 둘 다 켜고 끈다 */
  @IsOptional() @IsBoolean() autoReply?: boolean;
  @IsOptional() @IsString() @MaxLength(200) tone?: string;
  /** 채널마다 켜고 끄기 (on 과 같이) */
  @IsOptional() @IsIn(['ig', 'th', 'nv']) channel?: 'ig' | 'th' | 'nv';
  @IsOptional() @IsBoolean() on?: boolean;
  /** 댓글 대상: all(질문 뺀 모든 댓글) · pos(좋은 댓글만) */
  @IsOptional() @IsIn(['all', 'pos']) commentTarget?: 'all' | 'pos';
}
