import { IsIn, IsOptional, IsString, Length } from 'class-validator';

export class CareStatusDto {
  @IsIn(['OPEN', 'DONE', 'SKIPPED'], { message: '상태가 맞지 않아요.' })
  status!: string;
  /** 어떻게 했는지 (예: 통화함, 점검 방문 1/15 잡음) */
  @IsOptional() @IsString() @Length(0, 200) note?: string;
}
