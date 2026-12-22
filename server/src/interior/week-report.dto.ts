import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';

export class CreateWeekReportDto {
  /** 그 주의 아무 날 (없으면 지난주) */
  @IsOptional() @IsDateString() week?: string;
}

export class UpdateWeekReportDto {
  @IsOptional()
  @IsString()
  @Length(1, 900, { message: '보고 내용은 900자까지예요.' })
  text?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20, { message: '사진은 20장까지예요.' })
  @IsString({ each: true })
  photoIds?: string[];
}

export class PublishWeekReportDto {
  @IsBoolean() on!: boolean;
}
