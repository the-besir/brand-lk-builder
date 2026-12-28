import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { DRIVE_FOLDERS, TRASH_DAYS, type DriveShow } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  DriveAddDto,
  DriveCopyDto,
  DriveEditDto,
  DriveFoldersDto,
} from './site.dto';
import { DAY_MS, isBoss, WorkLib } from './work-lib';

interface FolderDef {
  name: string;
  show: DriveShow;
  lock: boolean;
  subs: string[];
}

const BASE_KEY = 'drive.base';
/** 현장 채팅방에 올린 파일이 같이 저장되는 칸. 회사가 칸을 바꿔도 늘 맨 끝에 있다 */
export const CHAT_DRIVE_FOLDER = '채팅방 백업';
const projectKey = (id: string) => `drive.folders.${id}`;
/** 처음 칸: 시안은 고객에게 보이고 나머지는 우리만 */
const DEFAULT_BASE: FolderDef[] = [...DRIVE_FOLDERS, '기타'].map((name) => ({
  name,
  show: name === '시안' ? 'all' : 'off',
  lock: false,
  subs: [],
}));

const include = {
  file: { select: { id: true, key: true, name: true, mime: true, size: true } },
} satisfies Prisma.DriveDocInclude;
type DocRow = Prisma.DriveDocGetPayload<{ include: typeof include }>;

/**
 * 현장 드라이브 (프로젝트 > 드라이브). 칸(폴더)은 회사 기본 칸을 현장마다 고쳐 쓴다.
 * 자료는 버전으로 쌓이고(root · no), 지우면 휴지통에 30일 있다. 잠근 칸은 대표 · 운영자만 본다.
 * 고치는 요청은 모두 드라이브 전체를 돌려준다(화면이 그대로 바꿔 그린다).
 */
@Injectable()
export class DriveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly lib: WorkLib,
  ) {}

  private async setting<T>(key: string): Promise<T | null> {
    const s = await this.prisma.setting.findUnique({ where: { key } });
    return (s?.value as T | undefined) ?? null;
  }

  private async put(u: AuthUser, key: string, value: unknown) {
    const v = value as Prisma.InputJsonValue;
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: v, updatedBy: u.id },
      update: { value: v, updatedBy: u.id },
    });
  }

  private async base() {
    return (await this.setting<FolderDef[]>(BASE_KEY)) ?? DEFAULT_BASE;
  }

  private async folders(projectId: string) {
    const fs =
      (await this.setting<FolderDef[]>(projectKey(projectId))) ??
      (await this.base());
    return fs.some((f) => f.name === CHAT_DRIVE_FOLDER)
      ? fs
      : [
          ...fs,
          { name: CHAT_DRIVE_FOLDER, show: 'off', lock: false, subs: [] },
        ];
  }

  /** 잠긴 칸은 대표 · 운영자만 */
  private async visible(u: AuthUser, projectId: string) {
    const fs = await this.folders(projectId);
    return isBoss(u) ? fs : fs.filter((f) => !f.lock);
  }

  private async mustFolder(u: AuthUser, projectId: string, name: string) {
    if (!(await this.visible(u, projectId)).some((f) => f.name === name))
      throw new BadRequestException('없는 칸이에요. 칸을 다시 골라 주세요.');
  }

  /** 버전 묶음 id (첫 버전) */
  private rootOf(d: { id: string; root: string | null }) {
    return d.root ?? d.id;
  }

  private async docs(u: AuthUser, projectId: string, ids: string[]) {
    const names = new Set(
      (await this.visible(u, projectId)).map((f) => f.name),
    );
    const ds = await this.prisma.driveDoc.findMany({
      where: { id: { in: ids }, projectId },
    });
    if (ds.length !== new Set(ids).size || ds.some((d) => !names.has(d.folder)))
      throw new NotFoundException('자료를 찾지 못했어요.');
    return ds;
  }

  /** 고른 자료의 모든 버전 */
  private family(ds: { id: string; root: string | null }[]) {
    const roots = [...new Set(ds.map((d) => this.rootOf(d)))];
    return {
      OR: [{ id: { in: roots } }, { root: { in: roots } }],
    } satisfies Prisma.DriveDocWhereInput;
  }

  /* ───────── 보기 ───────── */

  async get(u: AuthUser, projectId: string) {
    await this.lib.project(projectId);
    // 30일 지난 휴지통은 볼 때 지운다
    await this.purgeWhere({
      projectId,
      deletedAt: { lt: new Date(Date.now() - TRASH_DAYS * DAY_MS) },
    });
    const [folders, base, rows, photoCount] = await Promise.all([
      this.visible(u, projectId),
      this.base(),
      this.prisma.driveDoc.findMany({
        where: { projectId },
        include,
        orderBy: [{ createdAt: 'desc' }],
      }),
      this.prisma.sitePhoto.count({ where: { projectId } }),
    ]);
    const shown = new Set(folders.map((f) => f.name));
    const mine = rows.filter((r) => shown.has(r.folder));
    const [urls, names, linked] = await Promise.all([
      this.files.urls(mine.map((r) => r.file)),
      this.lib.names(mine.map((r) => r.by)),
      this.prisma.sitePhoto.findMany({
        where: { fileId: { in: mine.map((r) => r.fileId) } },
        select: { fileId: true },
      }),
    ]);
    const linkedSet = new Set(linked.map((x) => x.fileId));
    const view = (r: DocRow) => ({
      id: r.id,
      folder: r.folder,
      sub: r.sub,
      title: r.title,
      name: r.file.name,
      mime: r.file.mime,
      size: r.file.size,
      url: urls[r.file.id] ?? null,
      shared: r.shared,
      linked: linkedSet.has(r.fileId),
      byName: r.by ? (names[r.by] ?? null) : null,
      createdAt: r.createdAt.toISOString(),
      root: this.rootOf(r),
      deletedAt: r.deletedAt?.toISOString() ?? null,
      deletedBy: r.deletedBy,
    });
    const live = mine.filter((r) => !r.deletedAt);
    const groups = new Map<string, DocRow[]>();
    for (const r of live) {
      const k = this.rootOf(r);
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const docs = [...groups.values()].map((vs) => {
      const sorted = vs.sort((a, b) => b.no - a.no);
      return {
        ...view(sorted[0]),
        versions: sorted.map((v) => ({
          id: v.id,
          no: v.no,
          url: urls[v.file.id] ?? null,
          byName: v.by ? (names[v.by] ?? null) : null,
          createdAt: v.createdAt.toISOString(),
          size: v.file.size,
        })),
      };
    });
    const trashGroups = new Map<string, DocRow>();
    for (const r of mine.filter((x) => x.deletedAt)) {
      const k = this.rootOf(r);
      const was = trashGroups.get(k);
      if (!was || r.no > was.no) trashGroups.set(k, r);
    }
    const baseNames = new Set(base.map((b) => b.name));
    return {
      canManage: isBoss(u),
      folders: folders.map((f) => ({
        name: f.name,
        base: baseNames.has(f.name),
        open: f.show !== 'off',
        show: f.show,
        lock: f.lock,
        subs: f.subs,
        count: docs.filter((d) => d.folder === f.name).length,
      })),
      docs,
      trash: [...trashGroups.values()].map((r) => ({
        ...view(r),
        daysLeft: Math.max(
          0,
          TRASH_DAYS -
            Math.floor((Date.now() - r.deletedAt!.getTime()) / DAY_MS),
        ),
      })),
      photoCount,
    };
  }

  /* ───────── 올리기 · 고치기 ───────── */

  async add(u: AuthUser, projectId: string, d: DriveAddDto) {
    await this.lib.project(projectId);
    await this.lib.ownFiles(u, [d.fileId]);
    let folder = d.folder;
    let sub = d.sub?.trim() || null;
    let root: string | null = null;
    let no = 1;
    if (d.versionOf) {
      const [was] = await this.docs(u, projectId, [d.versionOf]);
      root = this.rootOf(was);
      folder = was.folder;
      sub = was.sub;
      const last = await this.prisma.driveDoc.aggregate({
        where: { OR: [{ id: root }, { root }] },
        _max: { no: true },
      });
      no = (last._max.no ?? 1) + 1;
    }
    await this.mustFolder(u, projectId, folder);
    const doc = await this.prisma.driveDoc.create({
      data: {
        projectId,
        fileId: d.fileId,
        folder,
        sub,
        title: d.title.trim(),
        root,
        no,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: d.versionOf ? 'drive.version' : 'drive.add',
      target: 'DriveDoc',
      targetId: doc.id,
      diff: { projectId, folder },
    });
    return this.get(u, projectId);
  }

  async edit(u: AuthUser, projectId: string, id: string, d: DriveEditDto) {
    const [doc] = await this.docs(u, projectId, [id]);
    if (d.folder) await this.mustFolder(u, projectId, d.folder);
    await this.prisma.driveDoc.updateMany({
      where: this.family([doc]),
      data: {
        title: d.title?.trim(),
        folder: d.folder,
        sub: d.sub === undefined ? undefined : d.sub?.trim() || null,
        shared: d.shared,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'drive.update',
      target: 'DriveDoc',
      targetId: id,
      diff: { ...d },
    });
    return this.get(u, projectId);
  }

  async copy(u: AuthUser, projectId: string, d: DriveCopyDto) {
    await this.mustFolder(u, projectId, d.folder);
    const ds = await this.docs(u, projectId, d.ids);
    await this.prisma.driveDoc.createMany({
      data: ds.map((x) => ({
        projectId,
        fileId: x.fileId,
        folder: d.folder,
        sub: d.sub?.trim() || null,
        title: x.title,
        shared: false,
        by: u.id,
      })),
    });
    await this.audit.log({
      actor: u,
      action: 'drive.copy',
      target: 'Project',
      targetId: projectId,
      diff: { count: ds.length, folder: d.folder },
    });
    return this.get(u, projectId);
  }

  /* ───────── 휴지통 ───────── */

  async trash(u: AuthUser, projectId: string, ids: string[]) {
    const ds = await this.docs(u, projectId, ids);
    await this.prisma.driveDoc.updateMany({
      where: { ...this.family(ds), deletedAt: null },
      data: { deletedAt: new Date(), deletedBy: u.name },
    });
    await this.audit.log({
      actor: u,
      action: 'drive.trash',
      target: 'Project',
      targetId: projectId,
      diff: { count: ds.length },
    });
    return this.get(u, projectId);
  }

  async restore(u: AuthUser, projectId: string, id: string) {
    const [doc] = await this.docs(u, projectId, [id]);
    await this.prisma.driveDoc.updateMany({
      where: this.family([doc]),
      data: { deletedAt: null, deletedBy: null },
    });
    return this.get(u, projectId);
  }

  async purge(u: AuthUser, projectId: string, id: string) {
    const [doc] = await this.docs(u, projectId, [id]);
    if (!doc.deletedAt)
      throw new BadRequestException(
        '휴지통에 있는 자료만 완전히 지울 수 있어요.',
      );
    await this.purgeWhere(this.family([doc]));
    await this.audit.log({
      actor: u,
      action: 'drive.purge',
      target: 'DriveDoc',
      targetId: id,
    });
    return this.get(u, projectId);
  }

  async emptyTrash(u: AuthUser, projectId: string) {
    const names = (await this.visible(u, projectId)).map((f) => f.name);
    await this.purgeWhere({
      projectId,
      deletedAt: { not: null },
      folder: { in: names },
    });
    await this.audit.log({
      actor: u,
      action: 'drive.purge',
      target: 'Project',
      targetId: projectId,
    });
    return this.get(u, projectId);
  }

  /** 자료를 지우고, 다른 데서 안 쓰는 파일이면 저장소에서도 지운다 */
  private async purgeWhere(where: Prisma.DriveDocWhereInput) {
    const ds = await this.prisma.driveDoc.findMany({
      where,
      select: { id: true, fileId: true },
    });
    if (!ds.length) return;
    await this.prisma.driveDoc.deleteMany({
      where: { id: { in: ds.map((d) => d.id) } },
    });
    const fileIds = [...new Set(ds.map((d) => d.fileId))];
    const still = await this.prisma.fileObject.findMany({
      where: { id: { in: fileIds } },
      select: {
        id: true,
        driveDocs: { select: { id: true }, take: 1 },
        sitePhoto: { select: { id: true } },
        projectDoc: { select: { id: true } },
      },
    });
    const memoUse = await this.prisma.projectMemo.findMany({
      where: { fileIds: { hasSome: fileIds } },
      select: { fileIds: true },
    });
    const consultUse = await this.prisma.consultLog.findMany({
      where: { fileIds: { hasSome: fileIds } },
      select: { fileIds: true },
    });
    // 채팅방에 남아 있는 파일은 자료실에서 지워도 원본을 남긴다
    const chatUse = await this.prisma.chatAttachment.findMany({
      where: { fileId: { in: fileIds } },
      select: { fileId: true },
    });
    const inMemo = new Set([
      ...memoUse.flatMap((m) => m.fileIds),
      ...consultUse.flatMap((m) => m.fileIds),
      ...chatUse.map((c) => c.fileId),
    ]);
    const free = still
      .filter(
        (f) =>
          !f.driveDocs.length &&
          !f.sitePhoto &&
          !f.projectDoc &&
          !inMemo.has(f.id),
      )
      .map((f) => f.id);
    await this.files.remove(free);
  }

  /* ───────── 칸 정리 ───────── */

  async setFolders(u: AuthUser, projectId: string, d: DriveFoldersDto) {
    await this.lib.project(projectId);
    if (!isBoss(u))
      throw new BadRequestException('칸 정리는 대표 · 총괄만 할 수 있어요.');
    const names = d.folders.map((f) => f.name.trim());
    if (new Set(names).size !== names.length)
      throw new BadRequestException('같은 이름의 칸이 있어요.');
    const before = await this.folders(projectId);
    const rename = Object.entries(d.rename).filter(
      ([from, to]) => before.some((f) => f.name === from) && names.includes(to),
    );
    // 이름을 바꾼 칸의 자료는 새 이름으로 옮긴다
    for (const [from, to] of rename)
      await this.prisma.driveDoc.updateMany({
        where: { projectId, folder: from },
        data: { folder: to },
      });
    const gone = before
      .map((f) => f.name)
      .filter(
        (n) => !names.includes(n) && !rename.some(([from]) => from === n),
      );
    if (gone.length) {
      const left = await this.prisma.driveDoc.count({
        where: { projectId, folder: { in: gone } },
      });
      if (left)
        throw new BadRequestException(
          `자료가 있는 칸은 지울 수 없어요: ${gone.join(', ')}. 자료를 옮기거나 지운 뒤 다시 해 주세요.`,
        );
    }
    const folders: FolderDef[] = d.folders.map((f) => ({
      name: f.name.trim(),
      show: f.lock ? 'off' : f.show,
      lock: f.lock,
      subs: [...new Set(f.subs.map((s) => s.trim()).filter(Boolean))].slice(
        0,
        30,
      ),
    }));
    await this.put(u, projectKey(projectId), folders);
    if (d.saveBase) await this.put(u, BASE_KEY, folders);
    await this.audit.log({
      actor: u,
      action: 'drive.folders',
      target: 'Project',
      targetId: projectId,
      diff: { folders: names, saveBase: d.saveBase },
    });
    return this.get(u, projectId);
  }
}
