import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';

/** 수집기 전용 키: Authorization: Bearer <COLLECTOR_TOKEN> (24자 이상). 키가 없으면 수집기 API 는 닫혀 있다 */
@Injectable()
export class CollectorGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const want = process.env.COLLECTOR_TOKEN ?? '';
    const got = (
      ctx.switchToHttp().getRequest<Request>().headers.authorization ?? ''
    ).replace(/^Bearer\s+/i, '');
    const a = Buffer.from(want);
    const b = Buffer.from(got);
    if (want.length < 24 || a.length !== b.length || !timingSafeEqual(a, b))
      throw new UnauthorizedException('수집기 키가 맞지 않아요.');
    return true;
  }
}
