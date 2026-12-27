import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** 사진 · 파일 하나 상한 (Supabase 무료 요금제 상한과 같다) */
export const CHAT_MAX_SIZE = 50 * 1024 * 1024;
/** 한 번에 붙일 수 있는 사진 · 파일 수 (화면과 같다) */
export const CHAT_MAX_FILES = 10;
/** 말 하나 길이 */
export const CHAT_MAX_TEXT = 4000;

export const CHAT_SCOPES = ['mine', 'available', 'archived'] as const;
export type ChatScope = (typeof CHAT_SCOPES)[number];

/* ───────── 방 ───────── */

export class RoomsQueryDto {
  @IsOptional() @IsIn(CHAT_SCOPES) scope?: ChatScope;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
}

export class RoomCreateDto {
  @IsString()
  @Length(1, 40, { message: '대화방 이름은 40자까지 쓸 수 있어요.' })
  name!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  userIds?: string[];
}

export class RoomRenameDto {
  @IsString()
  @Length(1, 40, { message: '대화방 이름은 40자까지 쓸 수 있어요.' })
  name!: string;
}

export class ByProjectQueryDto {
  /** 1 이면 연 사람이 바로 참여한다 */
  @IsOptional() @IsIn(['0', '1']) join?: string;
}

export class PrefsDto {
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsBoolean() muted?: boolean;
}

export class ArchiveDto {
  @IsBoolean() archived!: boolean;
}

export class ParticipantsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  add?: string[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  remove?: string[];
}

/* ───────── 말 ───────── */

export class FeedQueryDto {
  /** 1 이면 여기까지 읽은 것으로 남긴다 */
  @IsOptional() @IsIn(['0', '1']) seen?: string;
  /** 이 말 다음 것만 (새 말 받기 · 다음 대화 더보기) */
  @IsOptional() @IsString() @MaxLength(60) after?: string;
  /** 이 말 앞의 것 (이전 대화 더보기) */
  @IsOptional() @IsString() @MaxLength(60) before?: string;
  /** 이 말의 앞뒤 (찾은 말로 가기) */
  @IsOptional() @IsString() @MaxLength(60) around?: string;
  /** 이때 뒤로 고쳐지거나 지워진 말을 changed 로 */
  @IsOptional() @IsString() @MaxLength(40) since?: string;
}

export class SendDto {
  @IsOptional()
  @IsString()
  @MaxLength(CHAT_MAX_TEXT, {
    message: `말 하나는 ${CHAT_MAX_TEXT}자까지 보낼 수 있어요.`,
  })
  text?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CHAT_MAX_FILES, {
    message: `사진 · 파일은 한 번에 ${CHAT_MAX_FILES}개까지 보낼 수 있어요.`,
  })
  @IsString({ each: true })
  fileIds?: string[];
  @IsOptional() @IsString() @MaxLength(60) replyToId?: string;
}

export class EditDto {
  @IsString()
  @Length(1, CHAT_MAX_TEXT, {
    message: `말 하나는 ${CHAT_MAX_TEXT}자까지 보낼 수 있어요.`,
  })
  text!: string;
}

/* ───────── 파일 ───────── */

/** 채팅 첨부: 종류는 가리지 않는다 (사진 · PDF · 엑셀 · 한글 등) */
export class ChatUploadDto {
  @IsString() @Length(1, 200) name!: string;
  @IsString() @Length(1, 120) mime!: string;
  @IsInt()
  @Min(1)
  @Max(CHAT_MAX_SIZE, { message: '파일 하나는 50MB까지 보낼 수 있어요.' })
  size!: number;
  @IsOptional() @IsInt() width?: number;
  @IsOptional() @IsInt() height?: number;
}

/* ───────── 찾기 · 사진 ───────── */

export class RoomSearchDto {
  @IsString() @Length(1, 60) q!: string;
  @IsOptional() @IsIn(['talk', 'files']) tab?: 'talk' | 'files';
  @IsOptional() @IsString() @MaxLength(60) before?: string;
}

export class SearchDto {
  @IsString() @Length(1, 60) q!: string;
}

export class PhotosQueryDto {
  @IsOptional() @IsString() @MaxLength(60) before?: string;
}
