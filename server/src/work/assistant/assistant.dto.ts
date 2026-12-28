import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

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
