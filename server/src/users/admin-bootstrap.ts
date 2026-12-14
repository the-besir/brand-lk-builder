import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { hashSecret } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

/**
 * 첫 대표(ADMIN) 계정을 서버가 뜰 때 만든다.
 * - INITIAL_ADMIN_EMAIL · INITIAL_ADMIN_PASSWORD 가 있고, ADMIN 계정이 하나도 없을 때만 만든다.
 * - 한 번 만들어진 뒤에는 환경변수를 바꿔도 덮어쓰지 않는다(비밀번호 변경은 화면이나 user:create-admin 으로).
 * - 만든 뒤에는 Cloudtype 에서 INITIAL_ADMIN_PASSWORD 를 지워도 된다.
 */
@Injectable()
export class AdminBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrap.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap() {
    const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.INITIAL_ADMIN_PASSWORD;
    if (!email || !password) return;

    if (await this.prisma.user.count({ where: { kind: 'ADMIN' } })) return;
    if (password.length < 8) {
      this.logger.warn(
        'INITIAL_ADMIN_PASSWORD 는 8자 이상이어야 해서 대표 계정을 만들지 않았다.',
      );
      return;
    }

    const data = {
      name: process.env.INITIAL_ADMIN_NAME?.trim() || '대표',
      kind: 'ADMIN' as const,
      canApprove: true,
      canSeeCost: true,
      active: true,
      password: await hashSecret(password),
    };
    // 같은 이메일의 직원 계정이 이미 있으면 그 계정을 대표로 올린다.
    const u = await this.prisma.user.upsert({
      where: { email },
      create: { email, ...data },
      update: data,
    });
    await this.prisma.auditLog.create({
      data: {
        action: 'user.bootstrap',
        target: 'User',
        targetId: u.id,
        diff: { email, kind: data.kind },
      },
    });
    this.logger.log(`첫 대표 계정을 만들었다: ${email}`);
  }
}
