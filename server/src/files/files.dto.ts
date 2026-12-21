import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

export const IMAGE_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
];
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
