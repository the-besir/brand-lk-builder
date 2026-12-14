import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { hashSecret } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

/** 기본 관리자 계정. 로그인 아이디는 email 칸에 그대로 넣는다 */
const DEFAULT_ADMIN = {
  login: 'admin',
  password: 'thebesir2026!@',
  name: '관리자',
};

/**
 * 서버가 뜰 때 기본 관리자(ADMIN) 계정이 없으면 만든다.
 * 이미 있으면 건드리지 않는다. 화면에서 바꾼 비밀번호가 재시작으로 되돌아가지 않게 하려는 것.
 */
@Injectable()
export class AdminBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrap.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap() {
    const { login, password, name } = DEFAULT_ADMIN;
    const exists = await this.prisma.user.findUnique({
      where: { email: login },
      select: { id: true },
    });
    if (exists) return;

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
    this.logger.log(`기본 관리자 계정을 만들었다: ${login}`);
  }
}
