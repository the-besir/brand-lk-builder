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
  MemoQueryDto,
  MemoSaveDto,
  SiteLogSaveDto,
  ToDriveDto,
} from './site.dto';
import { day, iso, kstToday, WorkLib } from './work-lib';

const photoInclude = {
  file: { select: { id: true, key: true, name: true } },
} satisfies Prisma.SitePhotoInclude;
type PhotoRow = Prisma.SitePhotoGetPayload<{ include: typeof photoInclude }>;

/**
 * 프로젝트 > 현장 탭: 메모 · 현장일지 · 사진 모아보기 · 사진을 드라이브로.
 * 사진 파일은 비공개라 볼 때마다 서명된 주소를 붙인다.
 */
@Injectable()
export class SiteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly lib: WorkLib,
  ) {}

  /* ───────── 메모 ───────── */

  async memos(q: MemoQueryDto) {
    if (q.projectId) await this.lib.project(q.projectId);
    const s = q.q?.trim();
    const rows = await this.prisma.projectMemo.findMany({
      where: {
        projectId: q.projectId ?? null,
        ...(s
          ? {
              OR: [
                { title: { contains: s, mode: 'insensitive' } },
                { content: { contains: s, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const fileIds = [...new Set(rows.flatMap((r) => r.fileIds))];
    const [fs, names] = await Promise.all([
      fileIds.length
        ? this.prisma.fileObject.findMany({
            where: { id: { in: fileIds } },
            select: { id: true, key: true },
          })
        : [],
      this.lib.names(rows.map((r) => r.by)),
    ]);
    const urls = await this.files.urls(fs);
    return rows.map((r) => ({
      id: r.id,
      projectId: r.projectId,
      tag: r.tag,
      title: r.title,
      content: r.content,
      fileIds: r.fileIds,
      pinned: r.pinned,
      folder: r.folder,
      homePinned: r.homePinned,
      byName: r.by ? (names[r.by] ?? null) : null,
      createdAt: r.createdAt.toISOString(),
      photos: r.fileIds.map((fileId) => ({
        fileId,
        url: urls[fileId] ?? null,
      })),
    }));
  }

  private async memoFiles(
    u: AuthUser,
    ids: string[] | undefined,
    was: string[],
  ) {
    if (!ids) return undefined;
    const fresh = ids.filter((x) => !was.includes(x));
    const fs = await this.lib.ownFiles(u, fresh);
    if (fs.some((f) => !f.mime.startsWith('image/')))
      throw new BadRequestException('메모에는 사진만 붙일 수 있어요.');
    return [...new Set(ids)];
  }

  async addMemo(u: AuthUser, d: MemoSaveDto) {
    if (d.projectId) await this.lib.project(d.projectId);
    const fileIds = (await this.memoFiles(u, d.fileIds, [])) ?? [];
    if (!d.content?.trim() && !fileIds.length)
      throw new BadRequestException('메모 내용을 적어 주세요.');
    const m = await this.prisma.projectMemo.create({
      data: {
        projectId: d.projectId ?? null,
        tag: d.tag ?? '기타',
        title: d.title?.trim() || null,
        content: d.content?.trim() ?? '',
        fileIds,
        pinned: d.pinned ?? false,
        folder: d.projectId ? null : d.folder?.trim() || null,
        homePinned: d.projectId ? false : (d.homePinned ?? false),
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'memo.create',
      target: 'ProjectMemo',
      targetId: m.id,
    });
    return { id: m.id };
  }

  async editMemo(u: AuthUser, id: string, d: MemoSaveDto) {
    const m = await this.prisma.projectMemo.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('메모를 찾지 못했어요.');
    const fileIds = await this.memoFiles(u, d.fileIds, m.fileIds);
    await this.prisma.projectMemo.update({
      where: { id },
      data: {
        tag: d.tag,
        title: d.title === undefined ? undefined : d.title?.trim() || null,
        content: d.content?.trim(),
        fileIds,
        pinned: d.pinned,
        folder: d.folder === undefined ? undefined : d.folder?.trim() || null,
        homePinned: d.homePinned,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'memo.update',
      target: 'ProjectMemo',
      targetId: id,
    });
    return { id };
  }

  async removeMemo(u: AuthUser, id: string) {
    const m = await this.prisma.projectMemo.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('메모를 찾지 못했어요.');
    await this.prisma.projectMemo.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'memo.delete',
      target: 'ProjectMemo',
      targetId: id,
    });
    return { ok: true };
  }

  /* ───────── 현장일지 ───────── */

  private photoView(
    p: PhotoRow,
    urls: Record<string, string | null>,
    names: Record<string, string>,
  ) {
    return {
      id: p.id,
      logId: p.logId,
      fileId: p.fileId,
      trade: p.trade,
      caption: p.caption,
      hidden: p.hidden,
      takenAt: iso(p.takenAt),
      name: p.file.name,
      url: urls[p.file.id] ?? null,
      byName: p.by ? (names[p.by] ?? null) : null,
      createdAt: p.createdAt.toISOString(),
    };
  }

  async site(projectId: string) {
    await this.lib.project(projectId);
    const [logs, photos, tasks] = await Promise.all([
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
      this.lib.tasks(projectId),
    ]);
    const [urls, names] = await Promise.all([
      this.files.urls(photos.map((p) => p.file)),
      this.lib.names([...logs.map((l) => l.by), ...photos.map((p) => p.by)]),
    ]);
    const views = photos.map((p) => this.photoView(p, urls, names));
    return {
      logs: logs.map((l) => ({
        id: l.id,
        date: iso(l.date),
        content: l.content,
        weather: l.weather,
        workers: l.workers,
        trades: l.trades,
        open: l.open,
        byName: l.by ? (names[l.by] ?? null) : null,
        createdAt: l.createdAt.toISOString(),
        photos: views.filter((p) => p.logId === l.id),
      })),
      loose: views.filter((p) => !p.logId),
      tasks,
    };
  }

  /** 새 사진(fileIds)과 드라이브에서 고른 사진(docIds)을 일지 사진으로 */
  private async photoRows(
    u: AuthUser,
    projectId: string,
    logId: string,
    date: string,
    d: SiteLogSaveDto,
    trade: string | null,
  ) {
    const rows: Prisma.SitePhotoCreateManyInput[] = [];
    const fresh = await this.lib.ownFiles(u, d.fileIds ?? []);
    const used = await this.prisma.sitePhoto.findMany({
      where: { fileId: { in: fresh.map((f) => f.id) } },
      select: { id: true },
    });
    if (used.length)
      throw new BadRequestException('이미 붙인 사진이 들어 있어요.');
    for (const f of fresh) {
      if (!f.mime.startsWith('image/'))
        throw new BadRequestException('현장일지에는 사진만 붙일 수 있어요.');
      rows.push({
        projectId,
        logId,
        fileId: f.id,
        trade,
        takenAt: day(date),
        by: u.id,
      });
    }
    if (d.docIds?.length) {
      const docs = await this.prisma.driveDoc.findMany({
        where: { id: { in: d.docIds }, projectId, deletedAt: null },
        select: { fileId: true, title: true, file: { select: { mime: true } } },
      });
      const linked = new Set(
        (
          await this.prisma.sitePhoto.findMany({
            where: { fileId: { in: docs.map((x) => x.fileId) } },
            select: { fileId: true },
          })
        ).map((x) => x.fileId),
      );
      for (const x of docs)
        if (x.file.mime.startsWith('image/') && !linked.has(x.fileId))
          rows.push({
            projectId,
            logId,
            fileId: x.fileId,
            trade,
            caption: x.title,
            takenAt: day(date),
            by: u.id,
          });
    }
    return rows;
  }

  async addLog(u: AuthUser, projectId: string, d: SiteLogSaveDto) {
    await this.lib.project(projectId);
    const date = d.date ?? kstToday();
    const hasPhotos = !!(d.fileIds?.length || d.docIds?.length);
    if (!d.content?.trim() && !hasPhotos)
      throw new BadRequestException(
        '그날 있었던 일을 적거나 사진을 붙여 주세요.',
      );
    const trades = [...new Set(d.trades ?? [])];
    const log = await this.prisma.siteLog.create({
      data: {
        projectId,
        date: day(date),
        content: d.content?.trim() ?? '',
        trades,
        open: d.open ?? false,
        weather: d.weather ?? null,
        workers: d.workers?.trim() || null,
        by: u.id,
      },
    });
    const rows = await this.photoRows(
      u,
      projectId,
      log.id,
      date,
      d,
      trades[0] ?? null,
    );
    if (rows.length) await this.prisma.sitePhoto.createMany({ data: rows });
    await this.audit.log({
      actor: u,
      action: 'site.log.create',
      target: 'SiteLog',
      targetId: log.id,
      diff: { projectId, date, photos: rows.length },
    });
    return this.site(projectId);
  }

  async editLog(u: AuthUser, projectId: string, id: string, d: SiteLogSaveDto) {
    const l = await this.prisma.siteLog.findFirst({ where: { id, projectId } });
    if (!l) throw new NotFoundException('현장일지를 찾지 못했어요.');
    const date = d.date ?? iso(l.date);
    const trades = d.trades ? [...new Set(d.trades)] : l.trades;
    await this.prisma.siteLog.update({
      where: { id },
      data: {
        date: d.date ? day(d.date) : undefined,
        content: d.content?.trim(),
        trades: d.trades ? trades : undefined,
        open: d.open,
        weather: d.weather,
        workers:
          d.workers === undefined ? undefined : d.workers?.trim() || null,
      },
    });
    if (d.removePhotoIds?.length)
      // 일지에서 빼도 사진은 사진첩(사진만)에 남는다
      await this.prisma.sitePhoto.updateMany({
        where: { id: { in: d.removePhotoIds }, logId: id },
        data: { logId: null },
      });
    const rows = await this.photoRows(
      u,
      projectId,
      id,
      date,
      d,
      trades[0] ?? null,
    );
    if (rows.length) await this.prisma.sitePhoto.createMany({ data: rows });
    await this.audit.log({
      actor: u,
      action: 'site.log.update',
      target: 'SiteLog',
      targetId: id,
      diff: {
        open: d.open,
        photos: rows.length,
        removed: d.removePhotoIds?.length ?? 0,
      },
    });
    return this.site(projectId);
  }

  /** 일지 지우기. 붙어 있던 사진은 사진첩에 남는다 */
  async removeLog(u: AuthUser, projectId: string, id: string) {
    const l = await this.prisma.siteLog.findFirst({ where: { id, projectId } });
    if (!l) throw new NotFoundException('현장일지를 찾지 못했어요.');
    await this.prisma.siteLog.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'site.log.delete',
      target: 'SiteLog',
      targetId: id,
    });
    return this.site(projectId);
  }

  /* ───────── 사진 모아보기 ───────── */

  /** 현장일지 · 사진만 · 메모 · A/S · 도면(드라이브 '도면' 칸 사진) · 채팅(현장 채팅방 사진, 지운 말 · 파기한 말 제외) */
  async photos(projectId: string) {
    await this.lib.project(projectId);
    const [site, memos, as, plans, tasks, chat] = await Promise.all([
      this.prisma.sitePhoto.findMany({
        where: { projectId },
        include: { file: { select: { id: true, key: true } } },
        orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }],
        take: 1000,
      }),
      this.prisma.projectMemo.findMany({
        where: { projectId, fileIds: { isEmpty: false } },
        select: {
          id: true,
          title: true,
          content: true,
          fileIds: true,
          by: true,
          createdAt: true,
        },
      }),
      this.prisma.asPhoto.findMany({
        where: { ticket: { projectId } },
        include: {
          file: { select: { id: true, key: true } },
          ticket: { select: { title: true } },
        },
      }),
      this.prisma.driveDoc.findMany({
        where: {
          projectId,
          folder: '도면',
          deletedAt: null,
          file: { mime: { startsWith: 'image/' } },
        },
        include: { file: { select: { id: true, key: true } } },
      }),
      this.lib.tasks(projectId),
      this.prisma.chatRoom
        .findUnique({ where: { projectId }, select: { id: true } })
        .then((room) =>
          room
            ? this.prisma.chatAttachment.findMany({
                where: {
                  roomId: room.id,
                  image: true,
                  message: { deletedAt: null, redactedAt: null },
                },
                include: { message: { select: { userId: true, text: true } } },
                orderBy: { createdAt: 'desc' },
                take: 1000,
              })
            : [],
        ),
    ]);
    const memoFiles =
      memos.length || chat.length
        ? await this.prisma.fileObject.findMany({
            where: {
              id: {
                in: [
                  ...memos.flatMap((m) => m.fileIds),
                  ...chat.map((c) => c.fileId),
                ],
              },
            },
            select: { id: true, key: true },
          })
        : [];
    const urls = await this.files.urls([
      ...site.map((p) => p.file),
      ...memoFiles,
      ...as.map((p) => p.file),
      ...plans.map((p) => p.file),
    ]);
    const names = await this.lib.names([
      ...site.map((p) => p.by),
      ...memos.map((m) => m.by),
      ...plans.map((p) => p.by),
      ...chat.map((c) => c.message.userId),
    ]);
    const by = (id: string | null) => (id ? (names[id] ?? null) : null);
    const photos = [
      ...site.map((p) => ({
        id: p.id,
        source: p.logId ? '현장일지' : '사진만',
        url: urls[p.file.id] ?? null,
        date: iso(p.takenAt),
        caption: p.caption ?? '',
        trade: p.trade,
        byName: by(p.by),
        at: p.createdAt.toISOString(),
        logId: p.logId,
      })),
      ...memos.flatMap((m) =>
        m.fileIds.map((f) => ({
          id: `${m.id}:${f}`,
          source: '메모',
          url: urls[f] ?? null,
          date: m.createdAt.toISOString().slice(0, 10),
          caption: m.title ?? m.content.slice(0, 60),
          trade: null,
          byName: by(m.by),
          at: m.createdAt.toISOString(),
        })),
      ),
      ...as.map((p) => ({
        id: p.id,
        source: 'A/S',
        url: urls[p.file.id] ?? null,
        date: p.createdAt.toISOString().slice(0, 10),
        caption: `${p.ticket.title} · ${p.kind}`,
        trade: null,
        byName: null,
        at: p.createdAt.toISOString(),
      })),
      ...plans.map((p) => ({
        id: p.id,
        source: '도면',
        url: urls[p.file.id] ?? null,
        date: p.createdAt.toISOString().slice(0, 10),
        caption: p.title,
        trade: null,
        byName: by(p.by),
        at: p.createdAt.toISOString(),
      })),
      ...chat.map((c) => ({
        id: c.id,
        source: '채팅',
        url: urls[c.fileId] ?? null,
        date: c.createdAt.toISOString().slice(0, 10),
        caption: c.message.text.slice(0, 60),
        trade: null,
        byName: by(c.message.userId),
        at: c.createdAt.toISOString(),
      })),
    ].sort((a, b) =>
      a.date === b.date
        ? b.at.localeCompare(a.at)
        : b.date.localeCompare(a.date),
    );
    return { tasks, photos };
  }

  /* ───────── 현장 사진을 드라이브로 ───────── */

  async toDrive(u: AuthUser, projectId: string, d: ToDriveDto) {
    await this.lib.project(projectId);
    const ps = await this.prisma.sitePhoto.findMany({
      where: { id: { in: d.photoIds }, projectId },
      include: { file: { select: { name: true } } },
    });
    const have = new Set(
      (
        await this.prisma.driveDoc.findMany({
          where: {
            projectId,
            folder: d.folder,
            deletedAt: null,
            fileId: { in: ps.map((p) => p.fileId) },
          },
          select: { fileId: true },
        })
      ).map((x) => x.fileId),
    );
    const add = ps.filter((p) => !have.has(p.fileId));
    if (add.length)
      await this.prisma.driveDoc.createMany({
        data: add.map((p) => ({
          projectId,
          fileId: p.fileId,
          folder: d.folder,
          sub: d.byTrade ? p.trade : null,
          title:
            (p.caption || p.file.name.replace(/\.[^.]+$/, '')).slice(0, 100) ||
            '현장 사진',
          by: u.id,
        })),
      });
    await this.audit.log({
      actor: u,
      action: 'drive.from-site',
      target: 'Project',
      targetId: projectId,
      diff: { folder: d.folder, added: add.length },
    });
    return { added: add.length, skipped: d.photoIds.length - add.length };
  }
}
