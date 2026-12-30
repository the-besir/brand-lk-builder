import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Access } from '@prisma/client';
import { ADMIN_MENUS, isCostMenu, isOperatorMenu } from '@the-besir/shared';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { RULE_KEY, type Rule } from './auth.decorators';
import {
  CONSOLE_KINDS,
  isFullAccess,
  type AuthUser,
  type JwtPayload,
} from './auth.types';

const RANK: Record<Access, number> = { NONE: 0, READ: 1, WRITE: 2 };

/** 전역 가드. 컨트롤러별 규칙은 auth.decorators.ts 참고. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    if (
      req.path.startsWith('/agent/') ||
      req.path === '/' ||
      req.path === '/health'
    ) {
      return true;
    }
    const rule = this.reflector.getAllAndOverride<Rule | undefined>(RULE_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (rule?.type === 'public') return true;

    const user = await this.authenticate(req);
    req.user = user;
    if (!this.allowed(user, rule)) {
      throw new ForbiddenException('권한이 없어요.');
    }
    return true;
  }

  private async authenticate(req: Request): Promise<AuthUser> {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) throw new UnauthorizedException('로그인이 필요해요.');
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('로그인이 만료됐어요.');
    }
    const u = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { permissions: true },
    });
    if (!u || !u.active)
      throw new UnauthorizedException('사용할 수 없는 계정이에요.');
    const full = isFullAccess(u.kind);
    const access: Record<string, Access> = {};
    if (CONSOLE_KINDS.includes(u.kind)) {
      for (const k of Object.keys(ADMIN_MENUS)) {
        // 관리자 전용 메뉴는 대표 · 직원이면 권한 기록이 있어도 닫는다
        access[k] = isOperatorMenu(k)
          ? u.kind === 'OPERATOR'
            ? 'WRITE'
            : 'NONE'
          : full
            ? 'WRITE'
            : (u.permissions.find((p) => p.menu === k)?.access ?? 'NONE');
      }
    }
    return {
      id: u.id,
      kind: u.kind,
      name: u.name,
      canApprove: full || u.canApprove,
      canSeeCost: full || u.canSeeCost,
      access,
    };
  }

  private allowed(u: AuthUser, rule: Rule | undefined): boolean {
    const isConsole = CONSOLE_KINDS.includes(u.kind);
    switch (rule?.type) {
      case 'any':
        return true;
      case 'admin':
        return isFullAccess(u.kind);
      case 'approver':
        return isConsole && u.canApprove;
      case 'cost':
        return isConsole && u.canSeeCost;
      case 'menu':
        return (
          isConsole &&
          RANK[u.access[rule.menu] ?? 'NONE'] >= RANK[rule.level] &&
          (!isCostMenu(rule.menu) || u.canSeeCost)
        );
      default:
        return isConsole;
    }
  }
}
