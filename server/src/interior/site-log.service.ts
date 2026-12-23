import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AddPhotosDto,
  CreateSiteLogDto,
  PhotoInputDto,
  UpdatePhotoDto,
  UpdateSiteLogDto,
} from './site.dto';

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

const photoInclude = {
  file: {
    select: { id: true, key: true, name: true, width: true, height: true },
  },
} satisfies Prisma.SitePhotoInclude;

/**
 * 현장일지 · 사진. 사진 파일은 비공개 저장소에 있어서 볼 때마다 서명된 주소(7일)를 붙여 준다.
 * 올리는 순서: POST /files/upload 로 자리를 받아 브라우저가 올리고 → 그 fileId 를 일지 · 사진에 붙인다.
 */
@Injectable()
export class SiteLogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  /** 일지(최근 순)와 사진 전체 */
  async list(projectId: string) {
    await this.mustProject(projectId);
    const [logs, photos] = await Promise.all([
      this.prisma.siteLog.findMany({
        where: { projectId },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: 300,
      }),
      this.prisma.sitePhoto.findMany({
        where: { projectId },
        include: photoInclude,
        orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }],
        take: 1000,
      }),
    ]);
    const urls = await this.files.urls(photos.map((p) => p.file));
    const users = await this.userNames([
      ...logs.map((l) => l.by),
      ...photos.map((p) => p.by),
    ]);
    return {
      logs: logs.map((l) => ({
        ...l,
        byName: l.by ? (users[l.by] ?? null) : null,
      })),
      photos: photos.map(({ file, ...p }) => ({
        ...p,
        name: file.name,
        width: file.width,
        height: file.height,
        url: urls[file.id] ?? null,
        byName: p.by ? (users[p.by] ?? null) : null,
      })),
    };
  }

  async createLog(u: AuthUser, projectId: string, d: CreateSiteLogDto) {
    await this.mustProject(projectId);
    await this.checkFiles(u, d.photos ?? []);
    const log = await this.prisma.$transaction(async (tx) => {
      const l = await tx.siteLog.create({
        data: {
          projectId,
          date: day(d.date),
          weather: d.weather ?? null,
          workers: d.workers?.trim() || null,
          content: d.content.trim(),
          by: u.id,
        },
      });
      if (d.photos?.length)
        await tx.sitePhoto.createMany({
          data: d.photos.map((p) =>
            this.photoRow(u, projectId, p, l.id, d.date),
          ),
        });
      return l;
    });
    await this.audit.log({
      actor: u,
      action: 'site.log.create',
      target: 'SiteLog',
      targetId: log.id,
      diff: { projectId, date: d.date, photos: d.photos?.length ?? 0 },
    });
    return this.list(projectId);
  }

  async updateLog(
    u: AuthUser,
    projectId: string,
    lid: string,
    d: UpdateSiteLogDto,
  ) {
    const l = await this.prisma.siteLog.findFirst({
      where: { id: lid, projectId },
    });
    if (!l) throw new NotFoundException('현장일지를 찾지 못했어요.');
    await this.prisma.siteLog.update({
      where: { id: lid },
      data: {
        date: d.date ? day(d.date) : undefined,
        weather: d.weather,
        workers:
          d.workers === undefined ? undefined : d.workers?.trim() || null,
        content: d.content?.trim(),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'site.log.update',
      target: 'SiteLog',
      targetId: lid,
      diff: { ...d },
    });
    return this.list(projectId);
  }

  /** 일지 지우기. 붙어 있던 사진은 사진첩에 남는다 */
  async removeLog(u: AuthUser, projectId: string, lid: string) {
    const r = await this.prisma.siteLog.deleteMany({
      where: { id: lid, projectId },
    });
    if (!r.count) throw new NotFoundException('현장일지를 찾지 못했어요.');
    await this.audit.log({
      actor: u,
      action: 'site.log.delete',
      target: 'SiteLog',
      targetId: lid,
      diff: { projectId },
    });
    return this.list(projectId);
  }

  async addPhotos(u: AuthUser, projectId: string, d: AddPhotosDto) {
    await this.mustProject(projectId);
    let date = d.takenAt?.slice(0, 10) ?? kstToday();
    if (d.logId) {
      const l = await this.prisma.siteLog.findFirst({
        where: { id: d.logId, projectId },
        select: { date: true },
      });
      if (!l) throw new NotFoundException('현장일지를 찾지 못했어요.');
      if (!d.takenAt) date = l.date.toISOString().slice(0, 10);
    }
    await this.checkFiles(u, d.photos);
    await this.prisma.sitePhoto.createMany({
      data: d.photos.map((p) =>
        this.photoRow(u, projectId, p, d.logId ?? null, date),
      ),
    });
    await this.audit.log({
      actor: u,
      action: 'site.photo.create',
      target: 'Project',
      targetId: projectId,
      diff: { count: d.photos.length, logId: d.logId ?? null },
    });
    return this.list(projectId);
  }

  async updatePhoto(
    u: AuthUser,
    projectId: string,
    pid: string,
    d: UpdatePhotoDto,
  ) {
    const p = await this.prisma.sitePhoto.findFirst({
      where: { id: pid, projectId },
    });
    if (!p) throw new NotFoundException('사진을 찾지 못했어요.');
    await this.prisma.sitePhoto.update({
      where: { id: pid },
      data: {
        trade: d.trade === undefined ? undefined : d.trade || null,
        caption:
          d.caption === undefined ? undefined : d.caption?.trim() || null,
        hidden: d.hidden,
      },
    });
    return this.list(projectId);
  }

  /** 사진 지우기: 기록과 저장소 파일을 함께 */
  async removePhoto(u: AuthUser, projectId: string, pid: string) {
    const p = await this.prisma.sitePhoto.findFirst({
      where: { id: pid, projectId },
    });
    if (!p) throw new NotFoundException('사진을 찾지 못했어요.');
    await this.files.remove([p.fileId]); // SitePhoto 는 FileObject 삭제로 같이 지워진다
    await this.audit.log({
      actor: u,
      action: 'site.photo.delete',
      target: 'SitePhoto',
      targetId: pid,
      diff: { projectId },
    });
    return this.list(projectId);
  }

  private photoRow(
    u: AuthUser,
    projectId: string,
    p: PhotoInputDto,
    logId: string | null,
    date: string,
  ): Prisma.SitePhotoCreateManyInput {
    return {
      projectId,
      logId,
      fileId: p.fileId,
      trade: p.trade || null,
      caption: p.caption?.trim() || null,
      takenAt: day(date),
      by: u.id,
    };
  }

  /** 붙일 파일이 이 사람이 올린 것이고 아직 다른 사진에 쓰이지 않았는지 */
  private async checkFiles(u: AuthUser, photos: PhotoInputDto[]) {
    if (!photos.length) return;
    const ids = photos.map((p) => p.fileId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('같은 사진이 두 번 들어 있어요.');
    const fs = await this.prisma.fileObject.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        uploadedBy: true,
        sitePhoto: { select: { id: true } },
        expenseFile: { select: { id: true } },
        material: { select: { id: true } },
        asPhoto: { select: { id: true } },
        projectDoc: { select: { id: true } },
        punchPhoto: { select: { id: true } },
        inspectionPhoto: { select: { id: true } },
        designShot: { select: { id: true } },
      },
    });
    if (fs.length !== ids.length)
      throw new BadRequestException(
        '올린 사진을 찾지 못했어요. 다시 올려 주세요.',
      );
    if (
      fs.some(
        (f) =>
          f.uploadedBy !== u.id ||
          f.sitePhoto ||
          f.expenseFile ||
          f.material ||
          f.asPhoto ||
          f.projectDoc ||
          f.punchPhoto ||
          f.inspectionPhoto ||
          f.designShot,
      )
    )
      throw new BadRequestException('이 사진은 붙일 수 없어요.');
  }

  private async mustProject(id: string) {
    const p = await this.prisma.project.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
  }

  private async userNames(ids: (string | null)[]) {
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
}
