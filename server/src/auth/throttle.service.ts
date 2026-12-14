import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const MAX_FAILS = 5;
const LOCK_MINUTES = 10;

/** 로그인 실패 5번이면 10분 잠근다. key 는 "pw:<email>" 처럼 쓴다. */
@Injectable()
export class ThrottleService {
  constructor(private readonly prisma: PrismaService) {}

  async assertOpen(key: string) {
    const t = await this.prisma.loginThrottle.findUnique({ where: { key } });
    if (t?.lockedUntil && t.lockedUntil > new Date()) {
      const min = Math.ceil((t.lockedUntil.getTime() - Date.now()) / 60_000);
      throw new HttpException(
        `여러 번 틀려서 잠겼어요. ${min}분 뒤에 다시 해 주세요.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async fail(key: string) {
    const t = await this.prisma.loginThrottle.upsert({
      where: { key },
      create: { key, count: 1 },
      update: { count: { increment: 1 } },
    });
    if (t.count >= MAX_FAILS) {
      await this.prisma.loginThrottle.update({
        where: { key },
        data: {
          count: 0,
          lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000),
        },
      });
    }
  }

  async reset(key: string) {
    await this.prisma.loginThrottle.deleteMany({ where: { key } });
  }
}
