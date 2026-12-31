import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { isBoss, iso } from '../work-lib';

export interface Member {
  id: string;
  name: string;
  jobRole: string | null;
  orgRole: string;
  joinedOn: string | null;
}

/** 대표 · 총괄 (EXEC 공개 범위 · 잠근 폴더 · 연차 고치기) */
export const EXEC_ROLES = ['OWNER', 'GM'];

/**
 * 사무실 화면이 같이 쓰는 사람 정보: 팀원 목록(StaffProfile 의 직무 · 직급 · 입사일) · 대표 · 총괄인지 · 설정 값.
 * StaffProfile 이 없는 사람은 직무 없음 · 팀원(대표 · 운영자는 OWNER) · 입사일 없음으로 본다.
 */
@Injectable()
export class OfficePeople {
  constructor(private readonly prisma: PrismaService) {}

  /** 콘솔을 쓰는 사람 (대표 · 직원, 쉬는 계정 제외) */
  async members(): Promise<Member[]> {
    const us = await this.prisma.user.findMany({
      where: { kind: { in: ['ADMIN', 'STAFF'] }, active: true },
      select: { id: true, name: true, kind: true },
      orderBy: { createdAt: 'asc' },
    });
    const ps = await this.prisma.staffProfile.findMany({
      where: { userId: { in: us.map((u) => u.id) } },
    });
    const pm = new Map(ps.map((p) => [p.userId, p]));
    return us
      .map((u) => {
        const p = pm.get(u.id);
        return {
          sort: p?.sort ?? (u.kind === 'ADMIN' ? -1 : 0),
          m: {
            id: u.id,
            name: u.name,
            jobRole: p?.jobRole ?? null,
            orgRole: p?.orgRole ?? (u.kind === 'ADMIN' ? 'OWNER' : 'MEMBER'),
            joinedOn: p?.joinedOn ? iso(p.joinedOn) : null,
          },
        };
      })
      .sort((a, b) => a.sort - b.sort)
      .map((x) => x.m);
  }

  async orgRole(u: AuthUser) {
    if (isBoss(u)) return 'OWNER';
    const p = await this.prisma.staffProfile.findUnique({
      where: { userId: u.id },
      select: { orgRole: true },
    });
    return p?.orgRole ?? 'MEMBER';
  }

  /** 대표 · 총괄인지 */
  async exec(u: AuthUser) {
    return isBoss(u) || EXEC_ROLES.includes(await this.orgRole(u));
  }

  /**
   * 직원 승인 요청 설정. 팀 관리의 '직원 승인 요청' 카드(team.approval)가 기준이고,
   * 그 카드를 한 번도 저장하지 않았으면 예전 사무실 설정(office.requests.enabled, 기본 켬)을 따른다.
   */
  async requestConf(): Promise<{
    enabled: boolean;
    kinds: ('leave' | 'purchase' | 'issue')[];
  }> {
    const [team, legacy] = await Promise.all([
      this.prisma.setting.findUnique({ where: { key: 'team.approval' } }),
      this.setting('office.requests.enabled', true),
    ]);
    const v = team?.value as Partial<
      Record<'enabled' | 'leave' | 'purchase' | 'issue', boolean>
    > | null;
    if (!v) return { enabled: !!legacy, kinds: ['leave', 'purchase', 'issue'] };
    return {
      enabled: !!v.enabled,
      kinds: (['leave', 'purchase', 'issue'] as const).filter(
        (k) => v[k] !== false,
      ),
    };
  }

  async setting<T>(key: string, fallback: T): Promise<T> {
    const s = await this.prisma.setting.findUnique({ where: { key } });
    return (s?.value as T | undefined) ?? fallback;
  }

  async put(u: AuthUser, key: string, value: unknown) {
    const v = value as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: v, updatedBy: u.id },
      update: { value: v, updatedBy: u.id },
    });
  }
}
