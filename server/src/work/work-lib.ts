import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

export const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
export const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
export const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
export const DAY_MS = 86_400_000;
export const isBoss = (u: AuthUser) =>
  u.kind === 'ADMIN' || u.kind === 'OPERATOR';

/** 새 화면 API 들이 같이 쓰는 작은 일: 현장 확인 · 사람 이름 · 붙일 파일 확인 · 공정 */
@Injectable()
export class WorkLib {
  constructor(private readonly prisma: PrismaService) {}

  async project(id: string) {
    const p = await this.prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    return p;
  }

  async names(ids: (string | null | undefined)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return {} as Record<string, string>;
    const us = await this.prisma.user.findMany({
      where: { id: { in: uniq } },
      select: { id: true, name: true },
    });
    return Object.fromEntries(us.map((x) => [x.id, x.name])) as Record<
      string,
      string
    >;
  }

  /** 이 사람이 방금 올린 파일인지 (다른 사람 파일을 붙이지 못하게) */
  async ownFiles(u: AuthUser, ids: string[]) {
    if (!ids.length) return [];
    const uniq = [...new Set(ids)];
    const fs = await this.prisma.fileObject.findMany({
      where: { id: { in: uniq } },
      select: { id: true, key: true, uploadedBy: true, mime: true },
    });
    if (fs.length !== uniq.length)
      throw new BadRequestException(
        '올린 파일을 찾지 못했어요. 다시 올려 주세요.',
      );
    if (fs.some((f) => f.uploadedBy !== u.id))
      throw new BadRequestException('이 파일은 붙일 수 없어요.');
    return fs;
  }

  async tasks(projectId: string) {
    const ts = await this.prisma.scheduleTask.findMany({
      where: { projectId },
      orderBy: [{ startDate: 'asc' }, { sort: 'asc' }],
      select: { trade: true, name: true, startDate: true, endDate: true },
    });
    return ts.map((t) => ({
      trade: t.trade,
      name: t.name,
      startDate: iso(t.startDate),
      endDate: iso(t.endDate),
    }));
  }
}
