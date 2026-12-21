import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
} from 'class-validator';

export class UpdateShareDto {
  @IsOptional() @IsBoolean() on?: boolean;
  /** sched · photos · finish · pay */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  sections?: string[];
  /** 링크를 새로 만든다(전 링크는 막힌다) */
  @IsOptional() @IsBoolean() regenerate?: boolean;
}
