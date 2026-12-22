import { PROJECT_DOC_KINDS } from '@the-besir/shared';
import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';

const KIND_MSG = `종류는 ${PROJECT_DOC_KINDS.join(' · ')} 중에서 골라 주세요.`;

export class AddDocDto {
  @IsString() fileId!: string;
  @IsIn(PROJECT_DOC_KINDS, { message: KIND_MSG })
  kind!: string;
  @IsString()
  @Length(1, 100, { message: '문서 이름을 1~100자로 적어 주세요.' })
  title!: string;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
  /** 고객 페이지 '문서'에 보이기 */
  @IsOptional() @IsBoolean() shared?: boolean;
}

export class UpdateDocDto {
  @IsOptional()
  @IsIn(PROJECT_DOC_KINDS, { message: KIND_MSG })
  kind?: string;
  @IsOptional()
  @IsString()
  @Length(1, 100, { message: '문서 이름을 1~100자로 적어 주세요.' })
  title?: string;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
  @IsOptional() @IsBoolean() shared?: boolean;
}
