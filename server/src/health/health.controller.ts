import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller()
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** 배포 플랫폼의 기본 상태 확인(GET /)용. DB 를 보지 않고 바로 응답한다. */
  @Get()
  root() {
    return { ok: true, service: 'brand-lk-builder-server' };
  }

  @Get('health')
  async check() {
    const db = await this.prisma.$queryRaw`SELECT 1`
      .then(() => 'ok' as const)
      .catch(() => 'down' as const);
    return { ok: db === 'ok', db };
  }
}
