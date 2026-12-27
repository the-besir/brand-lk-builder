import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Length,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DRIVE_SHOW_KEYS, MEMO_TAGS, type DriveShow } from '@the-besir/shared';

const Nullable = () => ValidateIf((_, v) => v !== null);
const Ids = (max = 50) => [
  IsArray(),
  ArrayMaxSize(max),
  IsString({ each: true }),
];
const ids =
  (max = 50) =>
  (t: object, k: string) => {
    for (const d of Ids(max)) d(t, k);
  };

/* ───────── 메모 ───────── */

export class MemoQueryDto {
  @IsOptional() @IsString() projectId?: string;
  @IsOptional() @IsString() @Length(0, 60) q?: string;
}

export class MemoSaveDto {
  @IsOptional() @Nullable() @IsString() projectId?: string | null;
  @IsOptional() @IsIn(MEMO_TAGS) tag?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 80) title?: string | null;
  @IsOptional() @IsString() @Length(0, 5000) content?: string;
  @IsOptional() @ids(20) fileIds?: string[];
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) folder?: string | null;
  @IsOptional() @IsBoolean() homePinned?: boolean;
}

/* ───────── 현장일지 ───────── */

export class SiteLogSaveDto {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @ids(20) trades?: string[];
  @IsOptional() @IsString() @Length(0, 4000) content?: string;
  @IsOptional() @IsBoolean() open?: boolean;
  @IsOptional() @Nullable() @IsString() @Length(0, 20) weather?: string | null;
  @IsOptional() @Nullable() @IsString() @Length(0, 200) workers?: string | null;
  /** 새로 올린 사진 */
  @IsOptional() @ids(30) fileIds?: string[];
  /** 드라이브에서 고른 사진 */
  @IsOptional() @ids(30) docIds?: string[];
  /** 고칠 때 뺄 사진 (SitePhoto id) */
  @IsOptional() @ids(60) removePhotoIds?: string[];
}

export class ToDriveDto {
  @ids(200) photoIds!: string[];
  @IsString() @Length(1, 30) folder!: string;
  @IsOptional() @IsBoolean() byTrade?: boolean;
}

/* ───────── 드라이브 ───────── */

export class DriveAddDto {
  @IsString() fileId!: string;
  @IsString() @Length(1, 30) folder!: string;
  @IsOptional() @IsString() @Length(0, 30) sub?: string;
  @IsString() @Length(1, 100) title!: string;
  /** 이 자료의 새 버전으로 */
  @IsOptional() @IsString() versionOf?: string;
}

export class DriveEditDto {
  @IsOptional() @IsString() @Length(1, 100) title?: string;
  @IsOptional() @IsString() @Length(1, 30) folder?: string;
  @IsOptional() @Nullable() @IsString() @Length(0, 30) sub?: string | null;
  @IsOptional() @IsBoolean() shared?: boolean;
}

export class DriveIdsDto {
  @ids(200) ids!: string[];
}

export class DriveCopyDto {
  @ids(50) ids!: string[];
  @IsString() @Length(1, 30) folder!: string;
  @IsOptional() @IsString() @Length(0, 30) sub?: string;
}

export class DriveFolderDto {
  @IsString() @Length(1, 30) name!: string;
  @IsIn(DRIVE_SHOW_KEYS) show!: DriveShow;
  @IsBoolean() lock!: boolean;
  @ids(30) subs!: string[];
}

export class DriveFoldersDto {
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => DriveFolderDto)
  folders!: DriveFolderDto[];
  @IsObject() rename!: Record<string, string>;
  @IsBoolean() saveBase!: boolean;
}
