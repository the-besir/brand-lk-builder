import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DRIVE_FOLDERS, MEMO_NO_FOLDER, projectState } from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { FilesService } from '../../files/files.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { MemoQueryDto, MemoSaveDto } from '../site.dto';
import { day, isBoss, iso, kstToday, WorkLib } from '../work-lib';
import { OfficePeople } from './office-people';

const FOLDERS_KEY = 'office.memo.folders';
const LOG_PAGE = 30;

/** 현장 드라이브 칸 설정 (drive.service.ts 와 같은 키) */
interface FolderDef {
  name: string;
  lock: boolean;
}
const DRIVE_BASE_KEY = 'drive.base';
const driveKey = (id: string) => `drive.folders.${id}`;
const DRIVE_DEFAULT: FolderDef[] = [...DRIVE_FOLDERS, '기타'].map((name) => ({
  name,
  lock: false,
}));

/**
 * 사무실 > 회사 메모 · 현장일지 관리 · 드라이브(모든 현장 문서 모아 보기).
 * 회사 메모는 ProjectMemo 중 projectId 가 없는 것(projx/memos 와 같은 표). 폴더 목록은 Setting 에 둔다.
 */
@Injectable()
export class OfficeRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly lib: WorkLib,
    private readonly people: OfficePeople,
  ) {}

  /* ───────── 회사 메모 ───────── */

  private async folderList() {
    const saved = await this.people.setting<string[]>(FOLDERS_KEY, []);
    return Array.isArray(saved) ? saved : [];
  }

  async memos(u: AuthUser, q: MemoQueryDto) {
    const s = q.q?.trim();
    const [rows, saved, exec] = await Promise.all([
      this.prisma.projectMemo.findMany({
        where: {
          projectId: null,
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
      }),
      this.folderList(),
      this.people.exec(u),
    ]);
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
    // 폴더: 만들어 둔 것 + 메모에 적힌 것 (목록에서 빠진 폴더도 보이게)
    const used = rows.map((r) => r.folder).filter((f): f is string => !!f);
    const folders = [...new Set([...saved, ...used])];
    return {
      folders,
      memos: rows.map((r) => ({
        id: r.id,
        tag: r.tag,
        title: r.title,
        content: r.content,
        folder: r.folder,
        pinned: r.pinned,
        homePinned: r.homePinned,
        photos: r.fileIds.map((id) => ({ id, url: urls[id] ?? null })),
        fileIds: r.fileIds,
        by: r.by,
        byName: r.by ? (names[r.by] ?? null) : null,
        canEdit: exec || !r.by || r.by === u.id,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    };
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

  private cleanFolder(f: string | null | undefined) {
    const v = f?.trim() || null;
    return v === MEMO_NO_FOLDER ? null : v;
  }

  /** 회사 메모(projectId 없음) 또는 현장 메모(projectId) */
  async addMemo(u: AuthUser, d: MemoSaveDto) {
    if (d.projectId) await this.lib.project(d.projectId);
    const fileIds = (await this.memoFiles(u, d.fileIds, [])) ?? [];
    if (!d.content?.trim() && !d.title?.trim() && !fileIds.length)
      throw new BadRequestException('메모 내용을 적어 주세요.');
    const m = await this.prisma.projectMemo.create({
      data: {
        projectId: d.projectId ?? null,
        tag: d.tag ?? '기타',
        title: d.title?.trim() || null,
        content: d.content?.trim() ?? '',
        fileIds,
        pinned: d.pinned ?? false,
        folder: d.projectId ? null : this.cleanFolder(d.folder),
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
    return { id: m.id, projectId: m.projectId };
  }

  private async memo(u: AuthUser, id: string) {
    const m = await this.prisma.projectMemo.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('메모를 찾지 못했어요.');
    if (m.by && m.by !== u.id && !(await this.people.exec(u)))
      throw new ForbiddenException('쓴 사람과 대표 · 총괄만 고칠 수 있어요.');
    return m;
  }

  async editMemo(u: AuthUser, id: string, d: MemoSaveDto) {
    const m = await this.memo(u, id);
    const fileIds = await this.memoFiles(u, d.fileIds, m.fileIds);
    await this.prisma.projectMemo.update({
      where: { id },
      data: {
        tag: d.tag,
        title: d.title === undefined ? undefined : d.title?.trim() || null,
        content: d.content?.trim(),
        fileIds,
        pinned: d.pinned,
        folder:
          m.projectId || d.folder === undefined
            ? undefined
            : this.cleanFolder(d.folder),
        homePinned: m.projectId ? undefined : d.homePinned,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'memo.update',
      target: 'ProjectMemo',
      targetId: id,
    });
    return { id, projectId: m.projectId };
  }

  async removeMemo(u: AuthUser, id: string) {
    await this.memo(u, id);
    await this.prisma.projectMemo.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'memo.delete',
      target: 'ProjectMemo',
      targetId: id,
    });
    return { ok: true };
  }

  /** 폴더 만들기 · 이름 바꾸기 (바꾸면 안의 메모도 따라간다) */
  async saveFolder(u: AuthUser, name: string, from?: string) {
    const n = name.trim();
    if (!n || n === MEMO_NO_FOLDER)
      throw new BadRequestException('다른 폴더 이름을 적어 주세요.');
    const list = await this.folderList();
    const used = await this.prisma.projectMemo.findFirst({
      where: { projectId: null, folder: n },
      select: { id: true },
    });
    if (n !== from && (list.includes(n) || used))
      throw new BadRequestException('같은 이름의 폴더가 있어요.');
    let next: string[];
    if (from) {
      next = list.includes(from)
        ? list.map((f) => (f === from ? n : f))
        : [...list, n];
      await this.prisma.projectMemo.updateMany({
        where: { projectId: null, folder: from },
        data: { folder: n },
      });
    } else {
      if (list.length >= 50)
        throw new BadRequestException('폴더는 50개까지 만들 수 있어요.');
      next = [...list, n];
    }
    await this.people.put(u, FOLDERS_KEY, next);
    await this.audit.log({
      actor: u,
      action: from ? 'memo.folder.rename' : 'memo.folder.create',
      target: 'Setting',
      targetId: FOLDERS_KEY,
      diff: { name: n, from },
    });
    return { folders: next };
  }

  /** 폴더 지우기. 안의 메모는 바탕화면(폴더 없음)으로 */
  async removeFolder(u: AuthUser, name: string) {
    const list = await this.folderList();
    const next = list.filter((f) => f !== name);
    await this.prisma.projectMemo.updateMany({
      where: { projectId: null, folder: name },
      data: { folder: null },
    });
    await this.people.put(u, FOLDERS_KEY, next);
    await this.audit.log({
      actor: u,
      action: 'memo.folder.delete',
      target: 'Setting',
      targetId: FOLDERS_KEY,
      diff: { name },
    });
    return { folders: next };
  }

  /* ───────── 현장일지 관리 ───────── */

  /** 일지가 있거나 진행 중인 현장. 일지 수 · 오늘 쓴 일지 수 */
  async logProjects() {
    const today = day(kstToday());
    const [all, today0] = await Promise.all([
      this.prisma.siteLog.groupBy({
        by: ['projectId'],
        _count: { _all: true },
      }),
      this.prisma.siteLog.groupBy({
        by: ['projectId'],
        where: { date: today },
        _count: { _all: true },
      }),
    ]);
    const cnt = new Map(all.map((x) => [x.projectId, x._count._all]));
    const tc = new Map(today0.map((x) => [x.projectId, x._count._all]));
    const ps = await this.prisma.project.findMany({
      where: {
        deletedAt: null,
        OR: [
          { id: { in: [...cnt.keys()] } },
          { status: { in: ['STARTED', 'IN_PROGRESS'] } },
        ],
      },
      select: {
        id: true,
        name: true,
        alias: true,
        colorKey: true,
        status: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return ps
      .map((p) => ({
        id: p.id,
        name: p.name,
        alias: p.alias,
        colorKey: p.colorKey,
        state: projectState(p.status),
        logs: cnt.get(p.id) ?? 0,
        today: tc.get(p.id) ?? 0,
      }))
      .sort(
        (a, b) =>
          Number(b.state === 'IN_PROGRESS') -
            Number(a.state === 'IN_PROGRESS') || b.logs - a.logs,
      );
  }

  async logs(offset = 0, projectId?: string) {
    const where = {
      ...(projectId ? { projectId } : {}),
      project: { deletedAt: null },
    };
    const [total, rows] = await Promise.all([
      this.prisma.siteLog.count({ where }),
      this.prisma.siteLog.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip: offset,
        take: LOG_PAGE,
        include: {
          photos: {
            include: { file: { select: { id: true, key: true } } },
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
    ]);
    const [urls, names] = await Promise.all([
      this.files.urls(rows.flatMap((l) => l.photos.map((p) => p.file))),
      this.lib.names(rows.map((l) => l.by)),
    ]);
    return {
      total,
      logs: rows.map((l) => ({
        id: l.id,
        projectId: l.projectId,
        date: iso(l.date),
        weather: l.weather,
        workers: l.workers,
        content: l.content,
        byName: l.by ? (names[l.by] ?? null) : null,
        createdAt: l.createdAt.toISOString(),
        trades: l.trades,
        shared: l.open,
        photos: l.photos.map((p) => ({
          id: p.id,
          caption: p.caption,
          hidden: p.hidden,
          url: urls[p.file.id] ?? null,
        })),
      })),
    };
  }

  /** 고객 페이지에 올리기 · 내리기. 일지 사진도 같이 보이거나 숨는다 */
  async setLogShared(u: AuthUser, id: string, shared: boolean) {
    const l = await this.prisma.siteLog.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!l) throw new NotFoundException('현장일지를 찾지 못했어요.');
    await this.prisma.$transaction([
      this.prisma.siteLog.update({ where: { id }, data: { open: shared } }),
      this.prisma.sitePhoto.updateMany({
        where: { logId: id },
        data: { hidden: !shared },
      }),
    ]);
    await this.audit.log({
      actor: u,
      action: shared ? 'sitelog.share' : 'sitelog.unshare',
      target: 'SiteLog',
      targetId: id,
    });
    return { id, shared };
  }

  /* ───────── 드라이브 (모든 현장 문서) ───────── */

  /** 현장마다 잠근 칸 (대표 · 운영자만 본다. drive.service.ts 와 같은 규칙) */
  private async lockedFolders(projectIds: string[]) {
    const keys = [DRIVE_BASE_KEY, ...projectIds.map(driveKey)];
    const ss = await this.prisma.setting.findMany({
      where: { key: { in: keys } },
    });
    const sm = new Map(
      ss.map((s) => [s.key, s.value as unknown as FolderDef[]]),
    );
    const base = sm.get(DRIVE_BASE_KEY) ?? DRIVE_DEFAULT;
    return (projectId: string) =>
      new Set(
        (sm.get(driveKey(projectId)) ?? base)
          .filter((f) => f.lock)
          .map((f) => f.name),
      );
  }

  async drive(u: AuthUser) {
    const ps = await this.prisma.project.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        alias: true,
        colorKey: true,
        status: true,
        startDate: true,
        contractDate: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const rows = await this.prisma.driveDoc.findMany({
      where: { deletedAt: null, projectId: { in: ps.map((p) => p.id) } },
      include: {
        file: {
          select: { id: true, key: true, name: true, mime: true, size: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    const locked = isBoss(u)
      ? null
      : await this.lockedFolders(ps.map((p) => p.id));
    // 같은 자료의 버전 중 가장 새 것만
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      if (locked?.(r.projectId).has(r.folder)) continue;
      const k = r.root ?? r.id;
      const was = latest.get(k);
      if (!was || r.no > was.no) latest.set(k, r);
    }
    const docs = [...latest.values()];
    const [urls, names] = await Promise.all([
      this.files.urls(docs.map((d) => d.file)),
      this.lib.names(docs.map((d) => d.by)),
    ]);
    const count = new Map<string, number>();
    for (const d of docs)
      count.set(d.projectId, (count.get(d.projectId) ?? 0) + 1);
    // 현장 문서함 휴지통에 있는 자료 수 (드라이브 휴지통에서 현장별로 안내)
    const binned = await this.prisma.driveDoc.groupBy({
      by: ['projectId'],
      where: { deletedAt: { not: null }, projectId: { in: ps.map((p) => p.id) } },
      _count: { _all: true },
    });
    const trash = new Map(binned.map((b) => [b.projectId, b._count._all]));
    return {
      projects: ps.map((p) => ({
        id: p.id,
        name: p.name,
        alias: p.alias,
        colorKey: p.colorKey,
        state: projectState(p.status),
        year: (p.startDate ?? p.contractDate ?? p.createdAt).getUTCFullYear(),
        docs: count.get(p.id) ?? 0,
        trash: trash.get(p.id) ?? 0,
      })),
      docs: docs.map((d) => ({
        id: d.id,
        projectId: d.projectId,
        title: d.title,
        kind: d.folder,
        sub: d.sub,
        note: null,
        shared: d.shared,
        name: d.file.name,
        mime: d.file.mime,
        size: d.file.size,
        url: urls[d.file.id] ?? null,
        byName: d.by ? (names[d.by] ?? null) : null,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
      })),
    };
  }
}
