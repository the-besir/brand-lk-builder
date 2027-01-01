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

/** 화면에는 두 토큰만 (토큰 줄 id 는 안 내보낸다) */
const pick = ({ accessToken, refreshToken }: Tokens): Tokens => ({
  accessToken,
  refreshToken,
});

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

  /**
   * 갱신 토큰은 한 번만 쓴다(로테이션). 쓸 때마다 새 토큰으로 바뀌고 30일이 다시 시작된다.
   * 이미 쓴 토큰이 다시 오면:
   * - 1분 안: 화면이 API 를 동시에 불러 생긴 것 → 새 토큰을 준다
   * - 그 뒤라도 그 토큰으로 받은 다음 토큰을 아직 한 번도 안 썼으면: 응답을 못 받은 것(창 닫기 · 이동 · 잠자기) → 다음 토큰을 끊고 새로 준다
   * - 다음 토큰까지 이미 쓰였으면: 도난으로 보고 그 로그인(묶음)만 끊는다. 다른 기기 로그인은 그대로 둔다
   */
  async refresh(
    refreshToken: string,
    ip?: string,
    device?: string,
  ): Promise<Tokens> {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { user: true },
    });
    const now = new Date();
    // 로그아웃 · 비밀번호 바꿈 · 도난 차단은 만료시각을 당겨 두어 여기서 막힌다
    if (!row || row.expiresAt <= now || !row.user.active) {
      throw new UnauthorizedException('다시 로그인해 주세요.');
    }
    const family = row.family ?? row.id;
    const dev = device ?? row.device ?? undefined;

    if (!row.revokedAt) {
      // 동시에 온 두 갱신 중 하나만 여기로 (나머지는 아래 '이미 쓴 토큰' 길로)
      const claimed = await this.prisma.refreshToken.updateMany({
        where: { id: row.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (claimed.count) {
        const t = await this.tokensFor(row.user, dev, family);
        await this.prisma.refreshToken.update({
          where: { id: row.id },
          data: { replacedById: t.id },
        });
        return pick(t);
      }
      return pick(await this.tokensFor(row.user, dev, family));
    }

    if (now.getTime() - row.revokedAt.getTime() < REUSE_GRACE_MS) {
      return pick(await this.tokensFor(row.user, dev, family));
    }

    const next = row.replacedById
      ? await this.prisma.refreshToken.findUnique({
          where: { id: row.replacedById },
        })
      : null;
    if (next && !next.revokedAt && next.expiresAt > now) {
      // 다음 토큰을 못 받은 것: 그 토큰은 끊고 새로 준다
      await this.prisma.refreshToken.update({
        where: { id: next.id },
        data: { revokedAt: now, expiresAt: now },
      });
      const t = await this.tokensFor(row.user, dev, family);
      await this.prisma.refreshToken.update({
        where: { id: row.id },
        data: { replacedById: t.id },
      });
      return pick(t);
    }

    // 도난으로 보임: 이 로그인 묶음만 끊는다 (묶음이 없는 예전 토큰은 이 토큰만 막는다)
    if (row.family) {
      await this.prisma.refreshToken.updateMany({
        where: { family: row.family, expiresAt: { gt: now } },
        data: { revokedAt: now, expiresAt: now },
      });
    }
    await this.audit.log({
      actor: { id: row.userId, kind: row.user.kind },
      action: 'auth.refresh-reuse',
      ip,
    });
    throw new UnauthorizedException('다시 로그인해 주세요.');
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
    return pick(await this.tokensFor(user, device));
  }

  /** family 가 없으면 새 로그인: 첫 토큰 id 가 묶음 이름이 된다 */
  private async tokensFor(
    user: User,
    device?: string,
    family?: string,
  ): Promise<Tokens & { id: string }> {
    const payload: JwtPayload = { sub: user.id, kind: user.kind };
    const accessToken = await this.jwt.signAsync(payload);
    const refreshToken = randomToken();
    const row = await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        device: device?.slice(0, 200),
        family,
        expiresAt: new Date(Date.now() + REFRESH_DAYS * 86_400_000),
      },
    });
    if (!family) {
      await this.prisma.refreshToken.update({
        where: { id: row.id },
        data: { family: row.id },
      });
    }
    return { accessToken, refreshToken, id: row.id };
  }
}
