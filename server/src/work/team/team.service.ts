import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { StaffProfile, User, UserKind } from '@prisma/client';
import {
  ADMIN_MENUS,
  JOB_COLORS,
  JOB_ROLES_DEFAULT,
  JOB_ROLE_LIMIT,
  TEAM_PERM_KEYS,
  type AdminMenuKey,
  type TeamPermMap,
} from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import {
  decryptField,
  encryptField,
  hashSecret,
  maskPhone,
  normalizePhone,
  phoneHash,
} from '../../common/crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { iso } from '../work-lib';
import { TeamAccess, type Who } from './team-access';
import {
  TEAM_KEY,
  effectivePerms,
  fillMap,
  lockGM,
  roleOf,
  rolePermsFill,
  type OrgRole,
  type RolePerms,
} from './team-perms';
import type {
  ApprovalDto,
  JobRoleCreateDto,
  JobRolePatchDto,
  MemberPatchDto,
  TeamCreateDto,
  TeamPatchDto,
} from './team.dto';

const APPROVAL_DEFAULT = {
  enabled: false,
  leave: true,
  purchase: true,
  issue: true,
};
type Approval = typeof APPROVAL_DEFAULT;

/** 초대로 들어온 직원 · 팀장 · 팀원으로 낮춘 대표가 처음 받는 메뉴 권한 */
export const STAFF_MENUS_DEFAULT: Partial<
  Record<AdminMenuKey, 'READ' | 'WRITE'>
> = {
  dash: 'WRITE',
  sched: 'WRITE',
  office: 'WRITE',
  chat: 'WRITE',
  proj: 'WRITE',
  exp: 'WRITE',
  team: 'READ',
  lead: 'WRITE',
  studio: 'WRITE',
  mat: 'WRITE',
  as: 'WRITE',
  vend: 'WRITE',
};

/** 초대장 상태 */
export function inviteState(
  i: { acceptedAt: Date | null; expiresAt: Date },
  now = new Date(),
): 'PENDING' | 'EXPIRED' | 'ACCEPTED' {
  if (i.acceptedAt) return 'ACCEPTED';
  return i.expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : 'PENDING';
}

const CONSOLE: UserKind[] = ['ADMIN', 'STAFF'];

/**
 * 팀 관리 > 팀원 (메뉴 team). 직원 정보는 StaffProfile, 계정은 User.
 * 직급 대표(OWNER)는 계정 종류 ADMIN 과 맞춘다(대표 = 모든 메뉴).
 */
@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: TeamAccess,
  ) {}

  /* ───────── 설정 값 ───────── */

  private async setting<T>(key: string, def: T): Promise<T> {
    const s = await this.prisma.setting.findUnique({ where: { key } });
    return (s?.value as T) ?? def;
  }

  private async put(u: AuthUser, key: string, value: unknown) {
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: value as Prisma.InputJsonValue, updatedBy: u.id },
      update: { value: value as Prisma.InputJsonValue, updatedBy: u.id },
    });
  }

  /** 직무 표가 비었으면 기본 직무로 채운다 */
  async jobRoles() {
    let rows = await this.prisma.jobRole.findMany({
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
    });
    if (!rows.length) {
      await this.prisma.jobRole.createMany({
        data: JOB_ROLES_DEFAULT.map((j, i) => ({
          id: j.id,
          label: j.label,
          colorKey: j.colorKey,
          system: !!j.system,
          sort: i,
        })),
        skipDuplicates: true,
      });
      rows = await this.prisma.jobRole.findMany({
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      });
    }
    return rows;
  }

  /** 기본팀 (없으면 만든다) */
  private async defaultTeam() {
    const t = await this.prisma.orgTeam.findFirst({
      where: { isDefault: true },
    });
    if (t) return t;
    return this.prisma.orgTeam.create({
      data: { name: '기본팀', colorKey: 'cobalt', isDefault: true, sort: 0 },
    });
  }

  /* ───────── 한눈에 ───────── */

  async overview(u: AuthUser) {
    const w = await this.access.who(u);
    const kinds: UserKind[] =
      u.kind === 'OPERATOR' ? [...CONSOLE, 'OPERATOR'] : CONSOLE;
    const [users, teams, jobs, approval, prev] = await Promise.all([
      this.prisma.user.findMany({
        where: { kind: { in: kinds } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.orgTeam.findMany({
        orderBy: [{ isDefault: 'desc' }, { sort: 'asc' }, { createdAt: 'asc' }],
      }),
      this.jobRoles(),
      this.setting<Approval>(TEAM_KEY.approval, APPROVAL_DEFAULT),
      this.prisma.setting.findUnique({
        where: { key: TEAM_KEY.rolePermsPrev },
      }),
    ]);
    const profs = await this.prisma.staffProfile.findMany({
      where: { userId: { in: users.map((x) => x.id) } },
    });
    const pm = new Map(profs.map((p) => [p.userId, p]));
    const rows = users
      .map((x) => this.member(x, pm.get(x.id), u, w))
      .sort(
        (a, b) =>
          a.sort - b.sort || a.joinedAt.getTime() - b.joinedAt.getTime(),
      )
      .map(({ sort: _s, ...m }) => m);
    const members = rows.filter((m) => m.active);
    const former = rows.filter((m) => !m.active);

    const invites = w.perms['team.invite']
      ? (
          await this.prisma.staffInvite.findMany({
            orderBy: { createdAt: 'desc' },
            take: 200,
          })
        ).map((i) => {
          const state = inviteState(i);
          return {
            id: i.id,
            name: i.name,
            jobRole: i.jobRole,
            phone: maskPhone(decryptField(i.phoneEnc)),
            method: i.method as 'ALIMTALK' | 'LINK',
            state,
            expiresAt: i.expiresAt,
            acceptedAt: i.acceptedAt,
            createdAt: i.createdAt,
            sentAt: i.sentAt,
            token: state === 'PENDING' ? decryptField(i.tokenEnc) : null,
          };
        })
      : null;

    return {
      me: { id: u.id, role: w.role, boss: w.boss, perms: w.perms },
      org: {
        enabled: w.ctx.orgEnabled,
        teams: teams.map((t) => ({
          id: t.id,
          name: t.name,
          colorKey: t.colorKey,
          isDefault: t.isDefault,
          memberCount: members.filter((m) => m.teamId === t.id).length,
        })),
        rolePerms: w.ctx.orgEnabled ? w.ctx.rolePerms : null,
        canUndo: !!prev,
      },
      approval: { ...APPROVAL_DEFAULT, ...approval },
      jobRoles: jobs.map((j) => ({
        id: j.id,
        label: j.label,
        colorKey: j.colorKey,
        system: j.system,
        memberCount: members.filter((m) => m.jobRole === j.label).length,
      })),
      jobRoleLimit: JOB_ROLE_LIMIT,
      members,
      former,
      invites,
    };
  }

  private member(x: User, p: StaffProfile | undefined, u: AuthUser, w: Who) {
    const role = roleOf(x.kind, p?.orgRole);
    const base: TeamPermMap =
      role === 'LEAD' || role === 'MEMBER'
        ? w.ctx.rolePerms[role]
        : effectivePerms(role, null, w.ctx);
    const custom =
      (role === 'LEAD' || role === 'MEMBER') &&
      !!p?.perms &&
      typeof p.perms === 'object';
    return {
      id: x.id,
      name: x.name,
      email: x.email,
      phone: decryptField(x.phone),
      role,
      operator: x.kind === 'OPERATOR',
      jobRole: p?.jobRole ?? null,
      teamId: p?.teamId ?? null,
      joinedOn: p?.joinedOn ? iso(p.joinedOn) : null,
      joinedAt: x.createdAt,
      leftAt: p?.leftAt ?? null,
      active: x.active,
      me: x.id === u.id,
      custom,
      perms: custom
        ? fillMap(p.perms, base)
        : effectivePerms(role, null, w.ctx),
      lastLoginAt: x.lastLoginAt,
      sort: p?.sort ?? 1_000_000,
    };
  }

  /* ───────── 팀원 고치기 ───────── */

  private async target(id: string) {
    const x = await this.prisma.user.findUnique({ where: { id } });
    if (!x || !['ADMIN', 'STAFF', 'OPERATOR'].includes(x.kind))
      throw new NotFoundException('팀원을 찾지 못했어요.');
    const p = await this.prisma.staffProfile.findUnique({
      where: { userId: id },
    });
    return { x, p, role: roleOf(x.kind, p?.orgRole) };
  }

  private async ownerCount() {
    const admins = await this.prisma.user.count({
      where: { kind: 'ADMIN', active: true },
    });
    return admins;
  }

  async patchMember(u: AuthUser, id: string, d: MemberPatchDto) {
    const w = await this.access.who(u);
    const { x, role } = await this.target(id);
    const self = x.id === u.id;
    const canAssign = w.boss || !!w.perms['team.assign'];
    if (x.kind === 'OPERATOR' && u.kind !== 'OPERATOR')
      throw new ForbiddenException('운영자 계정은 바꿀 수 없어요.');

    const userData: Prisma.UserUpdateInput = {};
    const prof: Prisma.StaffProfileUncheckedUpdateInput = {};
    const diff: Record<string, unknown> = {};

    // 이름 · 이메일 · 전화 · 입사일: 본인이거나 배정 권한
    const basic =
      d.name !== undefined ||
      d.email !== undefined ||
      d.phone !== undefined ||
      d.joinedOn !== undefined;
    if (basic && !self && !canAssign)
      throw new ForbiddenException('다른 팀원의 정보를 고칠 권한이 없어요.');
    if (d.name !== undefined) userData.name = diff.name = d.name.trim();
    if (d.email !== undefined) {
      const email = d.email.trim().toLowerCase();
      if (email !== x.email) {
        const dup = await this.prisma.user.findUnique({ where: { email } });
        if (dup && dup.id !== id)
          throw new ConflictException('이미 쓰고 있는 이메일이에요.');
        userData.email = diff.email = email;
      }
    }
    if (d.phone !== undefined) {
      Object.assign(userData, await this.phoneData(d.phone, id));
      diff.phone = '(변경)';
    }
    if (d.joinedOn !== undefined) {
      if (d.joinedOn && !/^\d{4}-\d{2}-\d{2}$/.test(d.joinedOn))
        throw new BadRequestException('입사일을 확인해 주세요.');
      prof.joinedOn = d.joinedOn ? new Date(`${d.joinedOn}T00:00:00Z`) : null;
      diff.joinedOn = d.joinedOn;
    }

    // 직무 · 팀: 배정 권한
    if (d.jobRole !== undefined || d.teamId !== undefined) {
      if (!canAssign)
        throw new ForbiddenException('직무 · 소속팀을 바꿀 권한이 없어요.');
      if (d.jobRole !== undefined) {
        if (d.jobRole) {
          const j = await this.prisma.jobRole.findUnique({
            where: { label: d.jobRole },
          });
          if (!j) throw new BadRequestException('없는 직무예요.');
        }
        prof.jobRole = diff.jobRole = d.jobRole || null;
      }
      if (d.teamId !== undefined) {
        if (d.teamId) {
          const t = await this.prisma.orgTeam.findUnique({
            where: { id: d.teamId },
          });
          if (!t) throw new BadRequestException('없는 팀이에요.');
        }
        prof.teamId = diff.teamId = d.teamId || null;
      }
    }

    // 직급
    let nextRole: OrgRole | null = null;
    if (d.role !== undefined && d.role !== role) {
      nextRole = d.role as OrgRole;
      if (self) throw new BadRequestException('내 직급은 내가 바꿀 수 없어요.');
      if (x.kind === 'OPERATOR')
        throw new BadRequestException('운영자 계정의 직급은 바꿀 수 없어요.');
      if (!w.boss && !w.perms['team.assign'])
        throw new ForbiddenException('직급을 바꿀 권한이 없어요.');
      if ((nextRole === 'OWNER' || role === 'OWNER') && w.role !== 'OWNER')
        throw new ForbiddenException('대표 지정 · 해제는 대표만 할 수 있어요.');
      if ((nextRole === 'GM' || role === 'GM') && !w.boss)
        throw new ForbiddenException(
          '총괄매니저 지정 · 해제는 대표 · 총괄매니저만 할 수 있어요.',
        );
      if (role === 'OWNER' && (await this.ownerCount()) <= 1)
        throw new BadRequestException('대표가 한 명은 있어야 해요.');
      prof.orgRole = diff.role = nextRole;
      // 대표 = 계정 종류 ADMIN (모든 메뉴). 대표에서 내려오면 직원 계정이 된다
      if (nextRole === 'OWNER') userData.kind = 'ADMIN';
      else if (x.kind === 'ADMIN') userData.kind = 'STAFF';
      if (nextRole === 'OWNER' || nextRole === 'GM') prof.perms = Prisma.DbNull;
    }

    // 개인 예외 권한: 조직 켜짐 · 대표 · 총괄만 · 팀장 · 팀원에게만
    if (d.perms !== undefined) {
      const r = nextRole ?? role;
      if (!w.ctx.orgEnabled)
        throw new BadRequestException(
          '조직 · 권한 관리를 켜야 사람별 권한을 정할 수 있어요.',
        );
      if (!w.boss)
        throw new ForbiddenException(
          '사람별 권한은 대표 · 총괄매니저만 정해요.',
        );
      if (self) throw new BadRequestException('내 권한은 내가 바꿀 수 없어요.');
      if (d.perms && r !== 'LEAD' && r !== 'MEMBER')
        throw new BadRequestException('팀장 · 팀원만 따로 조정할 수 있어요.');
      prof.perms = d.perms
        ? Object.fromEntries(TEAM_PERM_KEYS.map((k) => [k, !!d.perms![k]]))
        : Prisma.DbNull;
      diff.perms = d.perms ? '(예외)' : '(기본값)';
    }

    if (!Object.keys(diff).length) return this.overview(u);

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(userData).length)
        await tx.user.update({ where: { id }, data: userData });
      if (Object.keys(prof).length)
        await tx.staffProfile.upsert({
          where: { userId: id },
          create: {
            ...(prof as Prisma.StaffProfileUncheckedCreateInput),
            userId: id,
          },
          update: prof,
        });
      // 총괄이 되면 메뉴를 모두 열고, 대표에서 팀장 · 팀원으로 내려오면 기본 묶음을 준다
      if (
        nextRole === 'GM' ||
        (nextRole && nextRole !== 'OWNER' && x.kind === 'ADMIN')
      )
        await this.grantMenus(tx, id, nextRole);
    });
    await this.audit.log({
      actor: u,
      action: 'team.member.update',
      target: 'User',
      targetId: id,
      diff: diff as Prisma.InputJsonValue,
    });
    return this.overview(u);
  }

  async grantMenus(
    tx: Prisma.TransactionClient,
    userId: string,
    role: OrgRole,
  ) {
    const menus =
      role === 'GM'
        ? Object.fromEntries(
            (Object.keys(ADMIN_MENUS) as AdminMenuKey[]).map((k) => [
              k,
              'WRITE' as const,
            ]),
          )
        : STAFF_MENUS_DEFAULT;
    await tx.menuPermission.deleteMany({ where: { userId } });
    await tx.menuPermission.createMany({
      data: Object.entries(menus).map(([menu, access]) => ({
        userId,
        menu,
        access: access,
      })),
    });
    if (role === 'GM')
      await tx.user.update({
        where: { id: userId },
        data: { canSeeCost: true, canApprove: true },
      });
  }

  private async phoneData(raw: string, exceptUserId: string) {
    const digits = normalizePhone(raw);
    if (!digits) return { phone: null, phoneHash: null };
    if (!/^01\d{8,9}$/.test(digits))
      throw new BadRequestException('휴대폰 번호를 확인해 주세요.');
    const hash = phoneHash(digits);
    const dup = await this.prisma.user.findUnique({
      where: { phoneHash: hash },
    });
    if (dup && dup.id !== exceptUserId)
      throw new ConflictException('이미 등록된 휴대폰 번호예요.');
    return { phone: encryptField(digits), phoneHash: hash };
  }

  async order(u: AuthUser, ids: string[]) {
    const w = await this.access.who(u);
    if (!w.boss && !w.perms['team.assign'])
      throw new ForbiddenException('순서를 바꿀 권한이 없어요.');
    const known = new Set(
      (
        await this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true },
        })
      ).map((x) => x.id),
    );
    const list = [...new Set(ids)].filter((x) => known.has(x));
    await this.prisma.$transaction(
      list.map((userId, sort) =>
        this.prisma.staffProfile.upsert({
          where: { userId },
          create: { userId, sort },
          update: { sort },
        }),
      ),
    );
    return this.overview(u);
  }

  async leave(u: AuthUser, id: string) {
    await this.access.need(u, 'team.reset');
    const { x, role } = await this.target(id);
    if (x.id === u.id)
      throw new BadRequestException('나를 퇴사 처리할 수는 없어요.');
    if (x.kind === 'OPERATOR')
      throw new BadRequestException('운영자 계정은 퇴사 처리할 수 없어요.');
    if (!x.active) throw new BadRequestException('이미 퇴사 처리한 분이에요.');
    if (role === 'OWNER' && (await this.ownerCount()) <= 1)
      throw new BadRequestException('대표가 한 명은 있어야 해요.');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { active: false } }),
      this.prisma.staffProfile.upsert({
        where: { userId: id },
        create: { userId: id, leftAt: now },
        update: { leftAt: now },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: id, expiresAt: { gt: now } },
        data: { revokedAt: now, expiresAt: now },
      }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'team.member.leave',
      target: 'User',
      targetId: id,
    });
    return this.overview(u);
  }

  async password(u: AuthUser, id: string, password: string) {
    await this.access.need(u, 'team.reset');
    const { x } = await this.target(id);
    if (x.kind === 'OPERATOR')
      throw new ForbiddenException('운영자 계정은 바꿀 수 없어요.');
    if (x.kind === 'ADMIN' && u.kind === 'STAFF')
      throw new ForbiddenException('대표 비밀번호는 대표만 바꿀 수 있어요.');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id },
        data: { password: await hashSecret(password) },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: id, expiresAt: { gt: now } },
        data: { revokedAt: now, expiresAt: now },
      }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'team.member.password',
      target: 'User',
      targetId: id,
    });
    return { ok: true };
  }

  /* ───────── 조직 · 승인 · 역할별 권한 ───────── */

  async setOrg(u: AuthUser, enabled: boolean) {
    await this.access.boss(u);
    if (enabled) {
      const t = await this.defaultTeam();
      // 팀이 없는 팀장 · 팀원은 기본팀으로
      const staff = await this.prisma.user.findMany({
        where: { kind: 'STAFF', active: true },
        select: { id: true },
      });
      const profs = await this.prisma.staffProfile.findMany({
        where: { userId: { in: staff.map((s) => s.id) } },
      });
      const pm = new Map(profs.map((p) => [p.userId, p]));
      const ops = staff
        .filter((s) => {
          const p = pm.get(s.id);
          const r = roleOf('STAFF', p?.orgRole);
          return (r === 'LEAD' || r === 'MEMBER') && !p?.teamId;
        })
        .map((s) =>
          this.prisma.staffProfile.upsert({
            where: { userId: s.id },
            create: { userId: s.id, teamId: t.id },
            update: { teamId: t.id },
          }),
        );
      if (ops.length) await this.prisma.$transaction(ops);
    }
    await this.put(u, TEAM_KEY.org, { enabled });
    await this.audit.log({
      actor: u,
      action: 'team.org',
      target: 'Setting',
      targetId: TEAM_KEY.org,
      diff: { enabled },
    });
    return this.overview(u);
  }

  async setApproval(u: AuthUser, d: ApprovalDto) {
    await this.access.boss(u);
    const cur = {
      ...APPROVAL_DEFAULT,
      ...(await this.setting<Approval>(TEAM_KEY.approval, APPROVAL_DEFAULT)),
    };
    const next: Approval = {
      enabled: d.enabled ?? cur.enabled,
      leave: d.leave ?? cur.leave,
      purchase: d.purchase ?? cur.purchase,
      issue: d.issue ?? cur.issue,
    };
    await this.put(u, TEAM_KEY.approval, next);
    await this.audit.log({
      actor: u,
      action: 'team.approval',
      target: 'Setting',
      targetId: TEAM_KEY.approval,
      diff: next,
    });
    return next;
  }

  async setRolePerms(
    u: AuthUser,
    perms: Record<string, Record<string, boolean>>,
  ) {
    const w = await this.access.boss(u);
    if (!w.ctx.orgEnabled)
      throw new BadRequestException(
        '조직 · 권한 관리를 켜야 직급별 권한을 정할 수 있어요.',
      );
    const cur = w.ctx.rolePerms;
    const next: RolePerms = rolePermsFill({
      // 총괄 칸은 대표만 바꾼다
      GM: w.role === 'OWNER' ? (perms.GM ?? cur.GM) : cur.GM,
      LEAD: perms.LEAD ?? cur.LEAD,
      MEMBER: perms.MEMBER ?? cur.MEMBER,
    });
    next.GM = lockGM(next.GM);
    await this.put(u, TEAM_KEY.rolePermsPrev, cur);
    await this.put(u, TEAM_KEY.rolePerms, next);
    await this.audit.log({
      actor: u,
      action: 'team.role-perms',
      target: 'Setting',
      targetId: TEAM_KEY.rolePerms,
      diff: next,
    });
    return this.overview(u);
  }

  async undoRolePerms(u: AuthUser) {
    await this.access.boss(u);
    const prev = await this.prisma.setting.findUnique({
      where: { key: TEAM_KEY.rolePermsPrev },
    });
    if (!prev) throw new BadRequestException('되돌릴 권한 설정이 없어요.');
    await this.put(u, TEAM_KEY.rolePerms, rolePermsFill(prev.value));
    await this.prisma.setting.delete({
      where: { key: TEAM_KEY.rolePermsPrev },
    });
    await this.audit.log({
      actor: u,
      action: 'team.role-perms.undo',
      target: 'Setting',
      targetId: TEAM_KEY.rolePerms,
    });
    return this.overview(u);
  }

  /* ───────── 직무 ───────── */

  async addJobRole(u: AuthUser, d: JobRoleCreateDto) {
    await this.access.need(u, 'team.assign');
    const rows = await this.jobRoles();
    if (rows.length >= JOB_ROLE_LIMIT)
      throw new BadRequestException(
        `직무는 ${JOB_ROLE_LIMIT}개까지 만들 수 있어요.`,
      );
    const label = d.label.trim();
    if (rows.some((r) => r.label === label))
      throw new ConflictException('같은 이름의 직무가 있어요.');
    const used = new Set(rows.map((r) => r.colorKey));
    const colorKey =
      d.colorKey ?? JOB_COLORS.find((c) => !used.has(c)) ?? 'cool';
    const j = await this.prisma.jobRole.create({
      data: {
        label,
        colorKey,
        sort: Math.max(0, ...rows.map((r) => r.sort)) + 1,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'team.job-role.create',
      target: 'JobRole',
      targetId: j.id,
      diff: { label },
    });
    return this.overview(u);
  }

  async patchJobRole(u: AuthUser, id: string, d: JobRolePatchDto) {
    await this.access.need(u, 'team.assign');
    await this.jobRoles();
    const j = await this.prisma.jobRole.findUnique({ where: { id } });
    if (!j) throw new NotFoundException('직무를 찾지 못했어요.');
    const label = d.label?.trim();
    if (label && label !== j.label) {
      const dup = await this.prisma.jobRole.findUnique({ where: { label } });
      if (dup) throw new ConflictException('같은 이름의 직무가 있어요.');
    }
    await this.prisma.$transaction([
      this.prisma.jobRole.update({
        where: { id },
        data: { label: label || undefined, colorKey: d.colorKey },
      }),
      // 직원 · 초대장은 이름으로 가리키니 같이 바꾼다
      ...(label && label !== j.label
        ? [
            this.prisma.staffProfile.updateMany({
              where: { jobRole: j.label },
              data: { jobRole: label },
            }),
            this.prisma.staffInvite.updateMany({
              where: { jobRole: j.label },
              data: { jobRole: label },
            }),
          ]
        : []),
    ]);
    await this.audit.log({
      actor: u,
      action: 'team.job-role.update',
      target: 'JobRole',
      targetId: id,
      diff: { ...d },
    });
    return this.overview(u);
  }

  async removeJobRole(u: AuthUser, id: string) {
    await this.access.need(u, 'team.assign');
    const j = await this.prisma.jobRole.findUnique({ where: { id } });
    if (!j) throw new NotFoundException('직무를 찾지 못했어요.');
    if (j.system) throw new BadRequestException('기본 직무는 지울 수 없어요.');
    await this.prisma.$transaction([
      this.prisma.staffProfile.updateMany({
        where: { jobRole: j.label },
        data: { jobRole: null },
      }),
      this.prisma.jobRole.delete({ where: { id } }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'team.job-role.delete',
      target: 'JobRole',
      targetId: id,
      diff: { label: j.label },
    });
    return this.overview(u);
  }

  /* ───────── 팀 ───────── */

  async addTeam(u: AuthUser, d: TeamCreateDto) {
    await this.access.need(u, 'team.teams');
    const rows = await this.prisma.orgTeam.findMany();
    if (rows.length >= 30)
      throw new BadRequestException('팀은 30개까지 만들 수 있어요.');
    const name = d.name.trim();
    if (rows.some((r) => r.name === name))
      throw new ConflictException('같은 이름의 팀이 있어요.');
    if (!rows.some((r) => r.isDefault)) await this.defaultTeam();
    const used = new Set(rows.map((r) => r.colorKey));
    const t = await this.prisma.orgTeam.create({
      data: {
        name,
        colorKey: d.colorKey ?? JOB_COLORS.find((c) => !used.has(c)) ?? 'cool',
        sort: Math.max(0, ...rows.map((r) => r.sort)) + 1,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'team.team.create',
      target: 'OrgTeam',
      targetId: t.id,
      diff: { name },
    });
    return this.overview(u);
  }

  async patchTeam(u: AuthUser, id: string, d: TeamPatchDto) {
    await this.access.need(u, 'team.teams');
    const t = await this.prisma.orgTeam.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('팀을 찾지 못했어요.');
    const name = d.name?.trim();
    if (name && name !== t.name) {
      const dup = await this.prisma.orgTeam.findFirst({ where: { name } });
      if (dup) throw new ConflictException('같은 이름의 팀이 있어요.');
    }
    await this.prisma.orgTeam.update({
      where: { id },
      data: { name: name || undefined, colorKey: d.colorKey },
    });
    await this.audit.log({
      actor: u,
      action: 'team.team.update',
      target: 'OrgTeam',
      targetId: id,
      diff: { ...d },
    });
    return this.overview(u);
  }

  /** 지우면 그 팀 사람과 현장은 기본팀으로 옮긴다 */
  async removeTeam(u: AuthUser, id: string) {
    await this.access.need(u, 'team.teams');
    const t = await this.prisma.orgTeam.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('팀을 찾지 못했어요.');
    if (t.isDefault) throw new BadRequestException('기본팀은 지울 수 없어요.');
    const def = await this.defaultTeam();
    await this.prisma.$transaction([
      this.prisma.staffProfile.updateMany({
        where: { teamId: id },
        data: { teamId: def.id },
      }),
      this.prisma.projectTeam.updateMany({
        where: { teamId: id },
        data: { teamId: def.id },
      }),
      this.prisma.orgTeam.delete({ where: { id } }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'team.team.delete',
      target: 'OrgTeam',
      targetId: id,
      diff: { name: t.name },
    });
    return this.overview(u);
  }

  /* ───────── 현장 · 팀 배정 ───────── */

  async projectTeams() {
    const [ps, links] = await Promise.all([
      this.prisma.project.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true, alias: true, status: true },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
      this.prisma.projectTeam.findMany(),
    ]);
    const m = new Map(links.map((l) => [l.projectId, l.teamId]));
    return ps.map((p) => ({
      id: p.id,
      name: p.alias || p.name,
      status: p.status,
      teamId: m.get(p.id) ?? null,
    }));
  }

  async setProjectTeam(u: AuthUser, projectId: string, teamId: string) {
    await this.access.need(u, 'team.teams');
    const p = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    if (teamId) {
      const t = await this.prisma.orgTeam.findUnique({ where: { id: teamId } });
      if (!t) throw new BadRequestException('없는 팀이에요.');
      await this.prisma.projectTeam.upsert({
        where: { projectId },
        create: { projectId, teamId },
        update: { teamId },
      });
    } else {
      await this.prisma.projectTeam.deleteMany({ where: { projectId } });
    }
    await this.audit.log({
      actor: u,
      action: 'team.project-team',
      target: 'Project',
      targetId: projectId,
      diff: { teamId: teamId || null },
    });
    return { id: projectId, teamId: teamId || null };
  }
}
