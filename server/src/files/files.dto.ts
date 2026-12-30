import { IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';

export const IMAGE_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
];
/** 지출 첨부(영수증 · 세금계산서)는 PDF 도 받는다 */
export const DOC_MIME = [...IMAGE_MIME, 'application/pdf'];
/** Supabase 무료 요금제의 파일 하나 상한이 50MB. 콘솔은 올리기 전에 긴 변 2000px JPEG 로 줄인다 */
export const MAX_UPLOAD = 50 * 1024 * 1024;

export class UploadDto {
  @IsString() @Length(1, 200) name!: string;
  @IsIn(IMAGE_MIME, {
    message: 'jpg · png · webp · heic 사진만 올릴 수 있어요.',
  })
  mime!: string;
  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD, { message: '사진 하나는 50MB까지 올릴 수 있어요.' })
  size!: number;
  @IsOptional() @IsInt() width?: number;
  @IsOptional() @IsInt() height?: number;
}

/** 지출 첨부: UploadDto 와 같고 PDF 도 받는다 (상속하면 부모의 mime 검사까지 붙어 따로 둔다) */
export class DocUploadDto {
  @IsString() @Length(1, 200) name!: string;
  @IsIn(DOC_MIME, {
    message: 'jpg · png · webp · heic 사진이나 PDF 만 올릴 수 있어요.',
  })
  mime!: string;
  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD, { message: '파일 하나는 50MB까지 올릴 수 있어요.' })
  size!: number;
  @IsOptional() @IsInt() width?: number;
  @IsOptional() @IsInt() height?: number;
}

/**
 * 현장 드라이브: 도면 · 한글 · 엑셀 · 문서 · 압축 파일 등 대부분 받는다.
 * 브라우저에서 바로 열리면 위험한 웹 문서(html · svg · js)만 막는다
 */
export class DriveUploadDto {
  @IsString() @Length(1, 200) name!: string;
  @IsString()
  @MaxLength(120)
  @Matches(/^(?!text\/html|application\/xhtml|image\/svg|text\/javascript|application\/(x-)?javascript)[\w.+-]+\/[\w.+-]+$/i, {
    message: '이 형식의 파일은 올릴 수 없어요 (html · svg · js).',
  })
  mime!: string;
  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD, { message: '파일 하나는 50MB까지 올릴 수 있어요.' })
  size!: number;
  @IsOptional() @IsInt() width?: number;
  @IsOptional() @IsInt() height?: number;
}

/** 인스타 · 스레드 게시물: 사진 · 영상 (mp4 · mov). 영상은 올린 뒤 서버가 mp4 로 압축한다 */
export const SNS_MIME = [...IMAGE_MIME, 'video/mp4', 'video/quicktime'];

export class SnsUploadDto {
  @IsString() @Length(1, 200) name!: string;
  @IsIn(SNS_MIME, {
    message:
      'jpg · png · webp · heic 사진이나 mp4 · mov 영상만 올릴 수 있어요.',
  })
  mime!: string;
  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD, { message: '파일 하나는 50MB까지 올릴 수 있어요.' })
  size!: number;
  @IsOptional() @IsInt() width?: number;
  @IsOptional() @IsInt() height?: number;
}

/** 브라우저가 서명된 주소로 저장소에 올리다 실패했을 때 알려 오는 것 (서버 기록에 남기려고) */
export class UploadFailedDto {
  @IsInt() @Min(0) @Max(999) status!: number;
  @IsOptional() @IsString() @MaxLength(500) body?: string;
}
