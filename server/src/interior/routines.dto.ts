import { IsBoolean, IsOptional, Matches } from 'class-validator';

export class UpdateRoutineDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  /** 매일 도는 시각 (KST, HH:MM) */
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: '시각은 07:30 처럼 주세요.',
  })
  time?: string;
}
