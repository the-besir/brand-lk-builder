import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  hashSecret,
  randomToken,
  sha256,
  verifySecret,
} from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { teamPermsOf } from '../work/team/team-perms';
import { CONSOLE_KINDS, type AuthUser, type JwtPayload } from './auth.types';
import { ThrottleService } from './throttle.service';

/** 마지막 사용(갱신)부터 30일. 쓸 때마다 새 토큰으로 바뀌며 30일이 다시 시작된다 */
const REFRESH_DAYS = 30;
/**
 * 화면이 API 를 여러 개 동시에 부르면 같은 갱신 토큰으로 갱신이 동시에 온다.
 * 바뀐 지 이 시간 안에 다시 온 것은 도난이 아니라 동시 요청으로 보고 새 토큰을 준다
 */
const REUSE_GRACE_MS = 60_000;

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly throttle: ThrottleService,
    private readonly audit: AuditService,
  ) {}

  /** 운영자·대표·직원: 이메일 + 비밀번호. 고객(CUSTOMER)은 휴대폰 인증으로 따로 들어온다(5단계) */
  async loginWithPassword(
    email: string,
    password: string,
    ip?: string,
    device?: string,
  ) {
    email = email.trim().toLowerCase();
    const key = `pw:${email}`;
    await this.throttle.assertOpen(key);
    const user = await this.prisma.user.findUnique({
      where: { email },
    });
    const ok =
      !!user &&
      user.active &&
      CONSOLE_KINDS.includes(user.kind) &&
      (await verifySecret(password, user.password));
    if (!ok) {
      await this.throttle.fail(key);
      throw new UnauthorizedException('아이디 또는 비밀번호가 맞지 않아요.');
    }
    await this.throttle.reset(key);
    return this.issue(user, ip, device, 'auth.login');
  }

  /** 갱신 토큰은 한 번만 쓴다. 이미 쓴 토큰이 다시 오면 도난으로 보고 그 사용자의 모든 로그인을 끊는다 */
  async refresh(
    refreshToken: string,
    ip?: string,
    device?: string,
  ): Promise<Tokens> {
    // 동시 요청: 방금(1분 안) 바뀐 토큰이면 새 토큰을 준다. 로그아웃 · 도난 차단된 것은 만료시각을 당겨 두어 여기 안 걸린다
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { user: true },
    });
    if (!row) throw new UnauthorizedException('다시 로그인해 주세요.');
    if (
      row.revokedAt &&
      Date.now() - row.revokedAt.getTime() < REUSE_GRACE_MS &&
      row.expiresAt > new Date() &&
      row.user.active
    ) {
      return this.tokensFor(row.user, device ?? row.device ?? undefined);
    }
    if (row.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { userId: row.userId, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date(), expiresAt: new Date() },
      });
      await this.audit.log({
        actor: { id: row.userId, kind: row.user.kind },
        action: 'auth.refresh-reuse',
        ip,
      });
      throw new UnauthorizedException('다시 로그인해 주세요.');
    }
    if (row.expiresAt < new Date() || !row.user.active) {
      throw new UnauthorizedException('다시 로그인해 주세요.');
    }
    const now = new Date();
    await this.prisma.refreshToken.update({
      where: { id: row.id },
      data: { revokedAt: now },
    });
    return this.tokensFor(row.user, device ?? row.device ?? undefined);
  }

  async logout(refreshToken: string) {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: sha256(refreshToken) },
      data: { revokedAt: new Date(), expiresAt: new Date() },
    });
  }

  async changePassword(user: AuthUser, current: string, next: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    if (!(await verifySecret(current, u.password))) {
      throw new BadRequestException('지금 비밀번호가 맞지 않아요.');
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: await hashSecret(next) },
    });
    await this.audit.log({
      actor: user,
      action: 'auth.password-change',
      target: 'User',
      targetId: user.id,
    });
  }

  async me(user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    return {
      user: {
        id: u.id,
        kind: u.kind,
        name: u.name,
        email: u.email,
        canApprove: user.canApprove,
        canSeeCost: user.canSeeCost,
      },
      access: user.access,
      /** 팀 관리의 권한 항목 (TEAM_PERMS). 화면 버튼을 숨기는 데 쓰고, 서버가 한 번 더 막는다 */
      perms: await teamPermsOf(this.prisma, user),
    };
  }

  private async issue(
    user: User,
    ip: string | undefined,
    device: string | undefined,
    action: string,
  ) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    await this.audit.log({ actor: user, action, ip });
    return this.tokensFor(user, device);
  }

  private async tokensFor(user: User, device?: string): Promise<Tokens> {
    const payload: JwtPayload = { sub: user.id, kind: user.kind };
    const accessToken = await this.jwt.signAsync(payload);
    const refreshToken = randomToken();
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        device: device?.slice(0, 200),
        expiresAt: new Date(Date.now() + REFRESH_DAYS * 86_400_000),
      },
    });
    return { accessToken, refreshToken };
  }
}
