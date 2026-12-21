import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { hashSecret } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

/** 첫 대표 계정 이름. 로그인 이메일 · 비밀번호는 환경변수 ADMIN_INITIAL_EMAIL · ADMIN_INITIAL_PASSWORD (공개 레포라 코드에 두지 않는다) */
const ADMIN_NAME = '관리자';

/**
 * 서버가 뜰 때 ADMIN_INITIAL_EMAIL 계정이 없으면 대표(ADMIN)로 만든다.
 * 이미 있으면 건드리지 않는다(첫 로그인 뒤 콘솔에서 비밀번호를 바꾼다). 화면에서 바꾼 비밀번호가 재시작으로 되돌아가지 않게 하려는 것.
 */
@Injectable()
export class AdminBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrap.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap() {
    const name = ADMIN_NAME;
    const login = process.env['ADMIN_INITIAL_EMAIL']?.trim().toLowerCase();
    const password = process.env['ADMIN_INITIAL_PASSWORD']?.trim();
    if (!login) {
      this.logger.warn(
        'ADMIN_INITIAL_EMAIL 이 비어 있어 첫 대표 계정을 확인하지 않았다',
      );
      return;
    }
    const exists = await this.prisma.user.findUnique({
      where: { email: login },
      select: { id: true },
    });
    if (exists) return;
    if (!password) {
      this.logger.warn(
        `첫 대표 계정(${login})이 없는데 ADMIN_INITIAL_PASSWORD 가 비어 있어 만들지 않았다. 값을 넣고 다시 시작하거나 user:create-admin 스크립트로 만든다`,
      );
      return;
    }

    const u = await this.prisma.user.create({
      data: {
        email: login,
        name,
        kind: 'ADMIN',
        canApprove: true,
        canSeeCost: true,
        active: true,
        password: await hashSecret(password),
      },
    });
    await this.prisma.auditLog.create({
      data: {
        action: 'user.bootstrap',
        target: 'User',
        targetId: u.id,
        diff: { email: login, kind: 'ADMIN' },
      },
    });
    this.logger.log(`첫 대표 계정을 만들었다: ${login}`);
  }
}
