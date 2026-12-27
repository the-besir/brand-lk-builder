import { ForbiddenException, Injectable } from '@nestjs/common';
import type { TeamPermMap } from '@the-besir/shared';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import {
  effectivePerms,
  permCtx,
  roleOf,
  type OrgRole,
  type RolePerms,
} from './team-perms';

export interface Who {
  role: OrgRole;
  boss: boolean;
  perms: TeamPermMap;
  ctx: { orgEnabled: boolean; rolePerms: RolePerms };
}

/** 요청한 사람의 직급 · 팀 권한을 읽고 확인한다 */
@Injectable()
export class TeamAccess {
  constructor(private readonly prisma: PrismaService) {}

  async who(u: AuthUser): Promise<Who> {
    const [ctx, prof] = await Promise.all([
      permCtx(this.prisma),
      this.prisma.staffProfile.findUnique({ where: { userId: u.id } }),
    ]);
    const role = roleOf(u.kind, prof?.orgRole);
    return {
      role,
      boss: role === 'OWNER' || role === 'GM',
      perms: effectivePerms(role, prof?.perms, ctx),
      ctx,
    };
  }

  /** 팀 권한 항목이 꺼져 있으면 막는다 */
  async need(u: AuthUser, key: string): Promise<Who> {
    const w = await this.who(u);
    if (!w.perms[key])
      throw new ForbiddenException(
        '이 일을 할 권한이 없어요. 대표 · 총괄매니저에게 부탁해 주세요.',
      );
    return w;
  }

  /** 대표 · 총괄매니저만 */
  async boss(u: AuthUser): Promise<Who> {
    const w = await this.who(u);
    if (!w.boss)
      throw new ForbiddenException('대표 · 총괄매니저만 바꿀 수 있어요.');
    return w;
  }
}
