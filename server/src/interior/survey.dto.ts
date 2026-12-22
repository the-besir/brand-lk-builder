import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class SurveyTradeDto {
  @IsString() @Length(1, 30) trade!: string;
  @IsInt() @Min(1) @Max(5) score!: number;
}

export class SurveyAnswerDto {
  @IsInt({ message: '별점을 골라 주세요.' })
  @Min(1, { message: '별점을 골라 주세요.' })
  @Max(5)
  score!: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SurveyTradeDto)
  trades?: SurveyTradeDto[];
  @IsOptional()
  @IsString()
  @Length(0, 1000, { message: '1,000자까지 적을 수 있어요.' })
  good?: string;
  @IsOptional()
  @IsString()
  @Length(0, 1000, { message: '1,000자까지 적을 수 있어요.' })
  improve?: string;
}

export class OpenSurveyDto {
  @IsString() projectId!: string;
}

export class FollowSurveyDto {
  @IsString()
  @Length(2, 300, { message: '어떻게 연락했는지 2자 이상 적어 주세요.' })
  note!: string;
}
