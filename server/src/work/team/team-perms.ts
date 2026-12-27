import type { UserKind } from '@prisma/client';
import {
  TEAM_PERMS,
  TEAM_PERM_KEYS,
  teamPermDefault,
  teamPermResolve,
  teamPermSingle,
  type TeamPermMap,
} from '@the-besir/shared';
import type { PrismaService } from '../../prisma/prisma.service';

/**
 * 팀 권한(TEAM_PERMS) 계산. auth/me · 팀 관리 · 다른 화면이 같이 쓴다.
 * 순수 함수(effectivePerms)와 DB 에서 읽어 오는 것(teamPermsOf)을 나눠 둔다.
 */

export type OrgRole = 'OWNER' | 'GM' | 'LEAD' | 'MEMBER';
export const ORG_ROLE_KEYS: OrgRole[] = ['OWNER', 'GM', 'LEAD', 'MEMBER'];
export type RoleCol = 'GM' | 'LEAD' | 'MEMBER';
export type RolePerms = Record<RoleCol, TeamPermMap>;

/** Setting 키 */
export const TEAM_KEY = {
  org: 'team.org', // { enabled }
  rolePerms: 'team.rolePerms', // { GM, LEAD, MEMBER }
  rolePermsPrev: 'team.rolePermsPrev', // 되돌리기 한 번
  approval: 'team.approval', // { enabled, leave, purchase, issue }
  vendorLink: 'team.vendorLink', // { phoneMode }
} as const;

/** 직급: StaffProfile 이 있으면 그것, 없으면 대표 계정(ADMIN · OPERATOR)은 대표, 직원은 팀원 */
export function roleOf(kind: UserKind, profileRole?: string | null): OrgRole {
  if (kind === 'ADMIN' || kind === 'OPERATOR') return 'OWNER';
  const r = profileRole as OrgRole | undefined;
  return r && ORG_ROLE_KEYS.includes(r) ? r : 'MEMBER';
}

/** 값이 빠진 항목은 기본값으로 채운다 (권한 항목이 나중에 늘어도 맞게) */
export function fillMap(v: unknown, base: TeamPermMap): TeamPermMap {
  const src = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return Object.fromEntries(
    TEAM_PERM_KEYS.map((k) => [
      k,
      typeof src[k] === 'boolean' ? src[k] : !!base[k],
    ]),
  );
}

export function rolePermsFill(v: unknown): RolePerms {
  const src = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    GM: lockGM(fillMap(src.GM, teamPermDefault('GM'))),
    LEAD: fillMap(src.LEAD, teamPermDefault('LEAD')),
    MEMBER: fillMap(src.MEMBER, teamPermDefault('MEMBER')),
  };
}

/** 총괄매니저가 끌 수 없는 항목은 늘 켠다 */
export function lockGM(m: TeamPermMap): TeamPermMap {
  const out = { ...m };
  for (const p of TEAM_PERMS) if (p.lockGM) out[p.key] = true;
  return out;
}

const allOn = (): TeamPermMap =>
  Object.fromEntries(TEAM_PERM_KEYS.map((k) => [k, true]));

/**
 * 한 사람의 실제 권한.
 * - 대표: 전부
 * - 조직 꺼짐: 총괄은 전부, 나머지는 단일팀 권한
 * - 조직 켜짐: 팀장 · 팀원은 개인 예외(custom)가 있으면 그것, 없으면 직급별 권한
 */
export function effectivePerms(
  role: OrgRole,
  custom: unknown,
  ctx: { orgEnabled: boolean; rolePerms: RolePerms },
): TeamPermMap {
  if (role === 'OWNER') return allOn();
  if (!ctx.orgEnabled) return role === 'GM' ? allOn() : teamPermSingle();
  if (role === 'GM') return teamPermResolve(ctx.rolePerms.GM);
  const base = ctx.rolePerms[role];
  const m = custom && typeof custom === 'object' ? fillMap(custom, base) : base;
  return teamPermResolve(m);
}

async function setting<T>(
  prisma: PrismaService,
  key: string,
): Promise<T | null> {
  const s = await prisma.setting.findUnique({ where: { key } });
  return (s?.value as T) ?? null;
}

export async function permCtx(prisma: PrismaService) {
  const [org, rp] = await Promise.all([
    setting<{ enabled?: boolean }>(prisma, TEAM_KEY.org),
    setting<unknown>(prisma, TEAM_KEY.rolePerms),
  ]);
  return { orgEnabled: !!org?.enabled, rolePerms: rolePermsFill(rp) };
}

/** 로그인 사용자의 팀 권한 (auth/me · 서버 검사용) */
export async function teamPermsOf(
  prisma: PrismaService,
  user: { id: string; kind: UserKind },
): Promise<TeamPermMap> {
  const [ctx, prof] = await Promise.all([
    permCtx(prisma),
    prisma.staffProfile.findUnique({ where: { userId: user.id } }),
  ]);
  return effectivePerms(roleOf(user.kind, prof?.orgRole), prof?.perms, ctx);
}
