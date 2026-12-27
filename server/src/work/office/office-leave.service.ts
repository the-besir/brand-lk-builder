import { ForbiddenException, Injectable } from '@nestjs/common';
import { LEAVE_BASIS_KEYS, type LeaveBasisKey } from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { day, iso, kstToday } from '../work-lib';
import { leaveGrant, leaveUse, occurrences } from './office-calc';
import { OfficePeople } from './office-people';
import type { LeaveGrantDto } from './office.dto';

const BASIS_KEY = 'office.leave.basis';
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * 연차: 해마다 사람별 부여 · 사용 · 잔여. 사용은 연차 · 반차 · 반반차 태그가 달린 팀 일정에서 센다.
 * 부여는 기준(회계연도 · 입사일 · 직접 입력)대로 계산하고, 사람마다 고친 값(OfficeLeaveGrant)이 있으면 그것을 쓴다.
 */
@Injectable()
export class OfficeLeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly people: OfficePeople,
  ) {}

  private async basis(): Promise<LeaveBasisKey> {
    // 기본은 직접 입력 (엘케이빌더가 수플렉스에서 쓰는 기준)
    const b = await this.people.setting<string>(BASIS_KEY, 'MANUAL');
    return (LEAVE_BASIS_KEYS as string[]).includes(b)
      ? (b as LeaveBasisKey)
      : 'MANUAL';
  }

  async get(u: AuthUser, year = Number(kstToday().slice(0, 4))) {
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const [canEdit, members, basis, grants, events] = await Promise.all([
      this.people.exec(u),
      this.people.members(),
      this.basis(),
      this.prisma.officeLeaveGrant.findMany({ where: { year } }),
      this.prisma.officeEvent.findMany({
        where: {
          leaveDays: { not: null },
          date: { lte: day(to) },
          OR: [
            { endDate: { gte: day(from) } },
            { date: { gte: day(from) } },
            { repeat: { not: null } },
          ],
        },
        orderBy: { date: 'asc' },
      }),
    ]);
    const gm = new Map(grants.map((g) => [g.userId, g]));
    const rows = members.map((m) => {
      const g = gm.get(m.id);
      const grant = leaveGrant(basis, m.joinedOn, year, g?.days ?? null);
      const uses = events
        .filter((e) => e.assigneeIds.includes(m.id))
        .flatMap((e) =>
          occurrences(
            {
              date: iso(e.date),
              endDate: e.endDate ? iso(e.endDate) : null,
              repeat: e.repeat,
              repeatUntil: e.repeatUntil ? iso(e.repeatUntil) : null,
            },
            from,
            to,
          ).map((d) => {
            const endDate = e.endDate && !e.repeat ? iso(e.endDate) : null;
            return {
              id: e.id,
              key: `${e.id}@${d}`,
              title: e.title,
              tag: e.tag,
              date: d,
              endDate,
              days: r2(leaveUse(e.leaveDays ?? 0, d, endDate, year)),
            };
          }),
        )
        .filter((x) => x.days > 0);
      const used = r2(uses.reduce((a, x) => a + x.days, 0));
      return {
        id: m.id,
        name: m.name,
        jobRole: m.jobRole,
        joinedOn: m.joinedOn,
        granted: grant.granted,
        manual: grant.manual,
        needJoin: grant.needJoin,
        memo: g?.memo ?? null,
        used,
        left: r2(grant.granted - used),
        uses,
      };
    });
    const sum = (k: 'granted' | 'used' | 'left') =>
      r2(rows.reduce((a, r) => a + r[k], 0));
    return {
      year,
      basis,
      canEdit,
      members: rows,
      total: { granted: sum('granted'), used: sum('used'), left: sum('left') },
    };
  }

  private async mustExec(u: AuthUser) {
    if (!(await this.people.exec(u)))
      throw new ForbiddenException('연차는 대표 · 총괄만 고칠 수 있어요.');
  }

  /** 한 사람의 그 해 부여 일수 · 입사일. days 가 null 이면 기준대로 되돌린다 */
  async setGrant(u: AuthUser, userId: string, d: LeaveGrantDto) {
    await this.mustExec(u);
    if (d.days == null)
      await this.prisma.officeLeaveGrant.deleteMany({
        where: { userId, year: d.year },
      });
    else
      await this.prisma.officeLeaveGrant.upsert({
        where: { userId_year: { userId, year: d.year } },
        create: {
          userId,
          year: d.year,
          days: d.days,
          memo: d.memo ?? null,
          by: u.id,
        },
        update: {
          days: d.days,
          memo: d.memo === undefined ? undefined : d.memo,
          by: u.id,
        },
      });
    // 입사일은 직원 정보(StaffProfile)에 둔다. 팀 관리 화면과 같은 값
    if (d.joinedOn !== undefined) {
      const joinedOn = d.joinedOn ? day(d.joinedOn) : null;
      await this.prisma.staffProfile.upsert({
        where: { userId },
        create: { userId, joinedOn },
        update: { joinedOn },
      });
    }
    await this.audit.log({
      actor: u,
      action: 'office.leave.grant',
      target: 'User',
      targetId: userId,
      diff: { year: d.year, days: d.days, joinedOn: d.joinedOn },
    });
    return this.get(u, d.year);
  }

  async setBasis(u: AuthUser, basis: string) {
    await this.mustExec(u);
    await this.people.put(u, BASIS_KEY, basis);
    await this.audit.log({
      actor: u,
      action: 'office.leave.basis',
      target: 'Setting',
      targetId: BASIS_KEY,
      diff: { basis },
    });
    return { basis };
  }
}
