import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Access, Prisma } from '@prisma/client';
import { ADMIN_MENUS, isOperatorMenu } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import { CONSOLE_KINDS, type AuthUser } from '../auth/auth.types';
import {
  decryptField,
  encryptField,
  hashSecret,
  maskPhone,
  normalizePhone,
  phoneHash,
} from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateUserDto, UpdateUserDto } from './users.dto';

const userInclude = {
  permissions: true,
} satisfies Prisma.UserInclude;

type UserRow = Prisma.UserGetPayload<{ include: typeof userInclude }>;

/** 응답용: 비밀번호 해시는 빼고, 전화번호는 가린다 */
function view(u: UserRow) {
  return {
    id: u.id,
    kind: u.kind,
    name: u.name,
    email: u.email,
    phone: maskPhone(decryptField(u.phone)),
    canApprove: u.canApprove,
    canSeeCost: u.canSeeCost,
    active: u.active,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    permissions: Object.fromEntries(
      u.permissions.map((p) => [p.menu, p.access]),
    ),
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const rows = await this.prisma.user.findMany({
      where: { kind: { in: [...CONSOLE_KINDS] } },
      include: userInclude,
      orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(view);
  }

  async create(actor: AuthUser, d: CreateUserDto) {
    const email = d.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException('이미 쓰고 있는 이메일이에요.');
    }
    const isAdmin = d.kind === 'ADMIN';
    const u = await this.prisma.user.create({
      data: {
        kind: d.kind,
        name: d.name.trim(),
        email,
        password: await hashSecret(d.password),
        canApprove: d.canApprove ?? isAdmin,
        canSeeCost: d.canSeeCost ?? isAdmin,
      },
      include: userInclude,
    });
    await this.audit.log({
      actor,
      action: 'user.create',
      target: 'User',
      targetId: u.id,
      diff: { kind: d.kind, email },
    });
    return view(u);
  }

  async update(actor: AuthUser, id: string, d: UpdateUserDto) {
    const u = await this.get(id);
    this.assertCanManage(actor, u);
    if (id === actor.id && (d.active === false || d.kind === 'STAFF')) {
      throw new BadRequestException(
        '내 계정을 끄거나 내 역할을 낮출 수는 없어요.',
      );
    }
    if (u.kind === 'OPERATOR' && d.kind) {
      throw new BadRequestException('운영자 계정의 종류는 바꿀 수 없어요.');
    }
    const phoneData = d.phone ? await this.phoneData(d.phone, id) : {};
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        name: d.name?.trim(),
        kind: d.kind,
        canApprove: d.canApprove,
        canSeeCost: d.canSeeCost,
        active: d.active,
        ...phoneData,
      },
      include: userInclude,
    });
    if (d.active === false) await this.revokeSessions(id);
    await this.audit.log({
      actor,
      action: 'user.update',
      target: 'User',
      targetId: id,
      diff: { ...d, phone: d.phone ? '(변경)' : undefined },
    });
    return view(updated);
  }

  async setPermissions(
    actor: AuthUser,
    id: string,
    perms: Record<string, Access>,
  ) {
    const u = await this.get(id);
    if (u.kind !== 'STAFF')
      throw new BadRequestException('직원 계정만 메뉴 권한이 있어요.');
    const valid = Object.entries(perms).filter(
      ([menu, access]) =>
        menu in ADMIN_MENUS &&
        !isOperatorMenu(menu) &&
        ['NONE', 'READ', 'WRITE'].includes(access),
    );
    await this.prisma.$transaction([
      this.prisma.menuPermission.deleteMany({ where: { userId: id } }),
      this.prisma.menuPermission.createMany({
        data: valid
          .filter(([, a]) => a !== 'NONE')
          .map(([menu, access]) => ({ userId: id, menu, access })),
      }),
    ]);
    await this.audit.log({
      actor,
      action: 'user.permissions',
      target: 'User',
      targetId: id,
      diff: Object.fromEntries(valid),
    });
    return view(await this.get(id));
  }

  async resetPassword(actor: AuthUser, id: string, password: string) {
    const u = await this.get(id);
    this.assertCanManage(actor, u);
    await this.prisma.user.update({
      where: { id },
      data: { password: await hashSecret(password) },
    });
    await this.revokeSessions(id);
    await this.audit.log({
      actor,
      action: 'user.password-reset',
      target: 'User',
      targetId: id,
    });
  }

  private async get(id: string) {
    const u = await this.prisma.user.findUnique({
      where: { id },
      include: userInclude,
    });
    if (!u || !CONSOLE_KINDS.includes(u.kind))
      throw new NotFoundException('계정을 찾을 수 없어요.');
    return u;
  }

  /** 운영자 계정은 운영자만 바꾼다 */
  private assertCanManage(actor: AuthUser, target: { kind: string }) {
    if (target.kind === 'OPERATOR' && actor.kind !== 'OPERATOR') {
      throw new ForbiddenException('운영자 계정은 바꿀 수 없어요.');
    }
  }

  private async phoneData(raw: string, exceptUserId?: string) {
    const digits = normalizePhone(raw);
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

  private async revokeSessions(userId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { userId, expiresAt: { gt: new Date() } },
      // 만료시각도 당겨야 auth.service 의 동시 요청 유예(1분)에 안 걸린다
      data: { revokedAt: new Date(), expiresAt: new Date() },
    });
  }
}
