import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { INVITE_DAYS } from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import {
  decryptField,
  encryptField,
  hashSecret,
  normalizePhone,
  phoneHash,
  randomToken,
  sha256,
} from '../../common/crypto';
import { CompanyService } from '../../interior/company.service';
import { MessagingService } from '../../messaging/messaging.service';
import { PrismaService } from '../../prisma/prisma.service';
import { DAY_MS, day, kstToday } from '../work-lib';
import { TeamAccess } from './team-access';
import { permCtx } from './team-perms';
import type { AcceptDto, InviteDto } from './team.dto';
import { STAFF_MENUS_DEFAULT, TeamService, inviteState } from './team.service';

/** 초대장 만료 시각: 보낸 때부터 INVITE_DAYS 일 */
export const inviteExpiry = (from = new Date()) =>
  new Date(from.getTime() + INVITE_DAYS * DAY_MS);

/** 토큰 모양이 아니면 DB 까지 가지 않는다 (randomToken = base64url 43자) */
export const tokenShape = (t: string) => /^[A-Za-z0-9_-]{40,60}$/.test(t);

/**
 * 팀원 초대. 알림톡 방식이면 바로 보낸다(솔라피 '팀원 초대' 템플릿, 없으면 문자).
 * 솔라피 키가 서버에 없으면 보내지 않고 example: true 를 돌려준다(화면이 링크를 직접 전하라고 안내).
 * 초대받은 사람은 admin /login/join/:token 에서 이메일 · 비밀번호를 정해 직원(STAFF) 계정을 만든다.
 */
@Injectable()
export class InviteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: TeamAccess,
    private readonly team: TeamService,
    private readonly messaging: MessagingService,
    private readonly company: CompanyService,
  ) {}

  /** 알림톡(없으면 문자)으로 초대장을 보낸다. 실패해도 초대장은 남기고 까닭을 돌려준다 */
  private async deliver(
    u: AuthUser,
    i: { id: string; name: string; phoneEnc: string | null },
    token: string,
  ) {
    const phone = decryptField(i.phoneEnc);
    if (!phone || !this.messaging.ready())
      return { example: true, sent: null, error: null };
    const co = await this.company.get();
    const admin = (
      process.env.ADMIN_URL || 'https://admin.lk-builder.com'
    ).replace(/\/$/, '');
    try {
      const r = await this.messaging.sendDirect({
        kind: 'team.invite',
        refId: i.id,
        toName: i.name,
        phone,
        vars: { 회사명: co.name, 이름: i.name, 토큰: token },
        smsText: [
          `[${co.name}] ${i.name}님, 팀에 초대되었습니다.`,
          '아래 주소에서 이메일과 비밀번호를 정하고 합류해 주세요.',
          `${admin}/login/join/${token}`,
        ].join('\n'),
        by: u.id,
      });
      return { example: false, sent: r.channel, error: null };
    } catch (e) {
      return { example: false, sent: null, error: (e as Error).message };
    }
  }

  async create(u: AuthUser, d: InviteDto) {
    const w = await this.access.need(u, 'team.invite');
    if (d.method === 'ALIMTALK' && !w.perms['client.alimtalk'])
      throw new ForbiddenException(
        '알림톡 발송 권한이 없어요. [링크만 발급]으로 보내 주세요.',
      );
    const jobs = await this.team.jobRoles();
    if (!jobs.some((j) => j.label === d.jobRole))
      throw new BadRequestException('없는 직무예요.');
    let phoneEnc: string | null = null;
    if (d.method === 'ALIMTALK') {
      const digits = normalizePhone(d.phone ?? '');
      if (!/^01\d{8,9}$/.test(digits))
        throw new BadRequestException('휴대폰 번호를 확인해 주세요.');
      phoneEnc = encryptField(digits);
    }
    const token = randomToken();
    const i = await this.prisma.staffInvite.create({
      data: {
        name: d.name.trim(),
        jobRole: d.jobRole,
        method: d.method,
        phoneEnc,
        tokenHash: sha256(token),
        tokenEnc: encryptField(token),
        expiresAt: inviteExpiry(),
        createdBy: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'team.invite.create',
      target: 'StaffInvite',
      targetId: i.id,
      diff: { name: i.name, jobRole: i.jobRole, method: i.method },
    });
    if (d.method !== 'ALIMTALK')
      return { token, example: false, sent: null, error: null };
    return { token, ...(await this.deliver(u, i, token)) };
  }

  /** 다시 보내기: 새 토큰 · 새 기한. 전 주소는 막힌다 */
  async resend(u: AuthUser, id: string) {
    const w = await this.access.need(u, 'team.invite');
    const i = await this.prisma.staffInvite.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('초대장을 찾지 못했어요.');
    if (i.acceptedAt)
      throw new BadRequestException('이미 합류한 초대장이에요.');
    if (i.method === 'ALIMTALK' && !w.perms['client.alimtalk'])
      throw new ForbiddenException('알림톡 발송 권한이 없어요.');
    const token = randomToken();
    const now = new Date();
    await this.prisma.staffInvite.update({
      where: { id },
      data: {
        tokenHash: sha256(token),
        tokenEnc: encryptField(token),
        expiresAt: inviteExpiry(now),
        sentAt: now,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'team.invite.resend',
      target: 'StaffInvite',
      targetId: id,
    });
    if (i.method !== 'ALIMTALK')
      return { token, example: false, sent: null, error: null };
    return { token, ...(await this.deliver(u, i, token)) };
  }

  /** 대기 중이면 취소, 지난 것은 기록 삭제 */
  async remove(u: AuthUser, id: string) {
    await this.access.need(u, 'team.invite');
    const i = await this.prisma.staffInvite.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('초대장을 찾지 못했어요.');
    await this.prisma.staffInvite.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'team.invite.delete',
      target: 'StaffInvite',
      targetId: id,
      diff: { name: i.name, state: inviteState(i) },
    });
    return { ok: true };
  }

  /* ───────── 초대받은 사람 (로그인 없음) ───────── */

  private async byToken(token: string) {
    if (!tokenShape(token))
      throw new NotFoundException('초대장을 찾지 못했어요.');
    const i = await this.prisma.staffInvite.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!i) throw new NotFoundException('초대장을 찾지 못했어요.');
    return i;
  }

  async open(token: string) {
    const i = await this.byToken(token);
    return {
      name: i.name,
      jobRole: i.jobRole,
      state: inviteState(i),
      expiresAt: i.expiresAt,
    };
  }

  async accept(token: string, d: AcceptDto) {
    const i = await this.byToken(token);
    const state = inviteState(i);
    if (state === 'ACCEPTED')
      throw new GoneException('이미 쓴 초대장이에요. 로그인해 주세요.');
    if (state === 'EXPIRED')
      throw new GoneException(
        '기한이 지난 초대장이에요. 초대한 분에게 새 초대장을 부탁해 주세요.',
      );
    const email = d.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } }))
      throw new ConflictException(
        '이미 쓰고 있는 이메일이에요. 다른 이메일을 적어 주세요.',
      );
    // 알림톡 초대면 받은 번호를 계정 번호로 쓴다 (이미 누가 쓰고 있으면 비워 둔다)
    const digits = decryptField(i.phoneEnc);
    let phone: { phone: string; phoneHash: string } | null = null;
    if (digits) {
      const h = phoneHash(digits);
      if (!(await this.prisma.user.findUnique({ where: { phoneHash: h } })))
        phone = { phone: encryptField(digits), phoneHash: h };
    }
    const [ctx, def, last] = await Promise.all([
      permCtx(this.prisma),
      this.prisma.orgTeam.findFirst({ where: { isDefault: true } }),
      this.prisma.staffProfile.aggregate({ _max: { sort: true } }),
    ]);
    const password = await hashSecret(d.password);
    const user = await this.prisma.$transaction(async (tx) => {
      // 동시에 두 번 눌러도 한 번만 쓰이게
      const claimed = await tx.staffInvite.updateMany({
        where: { id: i.id, acceptedAt: null, expiresAt: { gt: new Date() } },
        data: { acceptedAt: new Date() },
      });
      if (!claimed.count)
        throw new GoneException('이미 쓴 초대장이에요. 로그인해 주세요.');
      const nu = await tx.user.create({
        data: {
          kind: 'STAFF',
          name: i.name,
          email,
          password,
          ...(phone ?? {}),
        },
      });
      await tx.staffProfile.create({
        data: {
          userId: nu.id,
          jobRole: i.jobRole,
          orgRole: 'MEMBER',
          teamId: ctx.orgEnabled ? (def?.id ?? null) : null,
          joinedOn: day(kstToday()),
          sort: (last._max.sort ?? 0) + 1,
        },
      });
      await tx.menuPermission.createMany({
        data: Object.entries(STAFF_MENUS_DEFAULT).map(([menu, access]) => ({
          userId: nu.id,
          menu,
          access: access,
        })),
      });
      await tx.staffInvite.update({
        where: { id: i.id },
        data: { acceptedUserId: nu.id },
      });
      return nu;
    });
    await this.audit.log({
      action: 'team.invite.accept',
      target: 'User',
      targetId: user.id,
      diff: { inviteId: i.id, email },
    });
    return { ok: true };
  }
}
