import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { OfficeDriveAsset, OfficeDriveFolder } from '@prisma/client';
import { TRASH_DAYS } from '@the-besir/shared';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { FilesService } from '../../files/files.service';
import { PrismaService } from '../../prisma/prisma.service';
import { DAY_MS, WorkLib } from '../work-lib';
import type { CompanyActionDto } from './office.dto';
import { OfficePeople } from './office-people';

/** 처음 쓸 때 만들어 두는 폴더 */
const DEFAULT_FOLDERS = [
  { name: '회사 서류', locked: false },
  { name: '계약서 모음', locked: false },
  { name: '직원 서류', locked: true },
  { name: '교육 자료', locked: false },
];
const SEEDED_KEY = 'office.cdrive.seeded';
export const COMPANY_FILE_MAX = 15 * 1024 * 1024;

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  txt: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
  hwp: 'application/x-hwp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
export const mimeOf = (name: string) =>
  MIME[name.split('.').pop()?.toLowerCase() ?? ''] ??
  'application/octet-stream';

/**
 * 사무실 > 드라이브의 회사 폴더. 폴더는 나무 모양(parent), 잠근 폴더(과 그 아래)는 대표 · 총괄만 본다.
 * 파일은 서버를 거쳐 비공개 저장소에 둔다(FilesService.saveBuffer). 지우면 휴지통에 30일.
 */
@Injectable()
export class CompanyDriveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly lib: WorkLib,
    private readonly people: OfficePeople,
  ) {}

  private async seed() {
    if (await this.prisma.setting.findUnique({ where: { key: SEEDED_KEY } }))
      return;
    if (!(await this.prisma.officeDriveFolder.count()))
      await this.prisma.officeDriveFolder.createMany({
        data: DEFAULT_FOLDERS.map((f, i) => ({ ...f, sort: i })),
      });
    await this.prisma.setting.upsert({
      where: { key: SEEDED_KEY },
      create: { key: SEEDED_KEY, value: true },
      update: {},
    });
  }

  /** 볼 수 있는 폴더 (잠긴 폴더 아래는 모두 잠긴 것으로 본다) */
  private visible(all: OfficeDriveFolder[], exec: boolean) {
    if (exec) return all;
    const byId = new Map(all.map((f) => [f.id, f]));
    const hidden = (f: OfficeDriveFolder | undefined, depth = 0): boolean =>
      !!f && depth < 50 && (f.locked || hidden(byId.get(f.parent), depth + 1));
    return all.filter((f) => !hidden(f));
  }

  private async ctx(u: AuthUser) {
    const [exec, all] = await Promise.all([
      this.people.exec(u),
      this.prisma.officeDriveFolder.findMany({
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);
    const folders = this.visible(all, exec);
    const ids = new Set(['', ...folders.map((f) => f.id)]);
    return { exec, all, folders, ids };
  }

  async get(u: AuthUser) {
    await this.seed();
    // 30일 지난 휴지통은 볼 때 지운다
    const old = await this.prisma.officeDriveAsset.findMany({
      where: { deletedAt: { lt: new Date(Date.now() - TRASH_DAYS * DAY_MS) } },
      select: { id: true, fileId: true },
    });
    if (old.length) await this.purge(old);
    const { exec, folders, ids } = await this.ctx(u);
    const assets = await this.prisma.officeDriveAsset.findMany({
      where: { old: false, folder: { in: [...ids] } },
      orderBy: { createdAt: 'desc' },
    });
    const [fs, names] = await Promise.all([
      this.prisma.fileObject.findMany({
        where: { id: { in: assets.map((a) => a.fileId) } },
        select: { id: true, size: true },
      }),
      this.lib.names(assets.map((a) => a.by)),
    ]);
    const size = new Map(fs.map((f) => [f.id, f.size]));
    return {
      exec,
      folders: folders.map((f) => ({
        id: f.id,
        parent: f.parent,
        name: f.name,
        locked: f.locked,
      })),
      assets: assets.map((a) => ({
        id: a.id,
        folder: a.folder,
        name: a.name,
        by: a.by ? (names[a.by] ?? '') : '',
        at: a.createdAt.toISOString(),
        size: size.get(a.fileId) ?? 0,
        deleted: !!a.deletedAt,
        version: a.version,
      })),
    };
  }

  private async purge(rows: { id: string; fileId: string }[]) {
    await this.prisma.officeDriveAsset.deleteMany({
      where: { id: { in: rows.map((r) => r.id) } },
    });
    await this.files.remove(rows.map((r) => r.fileId));
  }

  private folderOf(folders: OfficeDriveFolder[], id: string) {
    const f = folders.find((x) => x.id === id);
    if (!f) throw new NotFoundException('폴더를 찾지 못했어요.');
    return f;
  }

  private async assetOf(ids: Set<string>, id: string) {
    const a = await this.prisma.officeDriveAsset.findUnique({ where: { id } });
    if (!a || !ids.has(a.folder))
      throw new NotFoundException('파일을 찾지 못했어요.');
    return a;
  }

  /** 같은 파일의 모든 버전 */
  private family(a: OfficeDriveAsset) {
    return { folder: a.folder, name: a.name };
  }

  async change(u: AuthUser, d: CompanyActionDto) {
    const { exec, all, folders, ids } = await this.ctx(u);
    const value = d.value?.trim() ?? '';
    switch (d.action) {
      case 'add': {
        if (d.id && !ids.has(d.id))
          throw new NotFoundException('폴더를 찾지 못했어요.');
        if (!value) throw new BadRequestException('폴더 이름을 적어 주세요.');
        if (folders.some((f) => f.parent === d.id && f.name === value))
          throw new BadRequestException('같은 이름의 폴더가 있어요.');
        const last = all
          .filter((f) => f.parent === d.id)
          .reduce((m, f) => Math.max(m, f.sort), -1);
        await this.prisma.officeDriveFolder.create({
          data: { parent: d.id, name: value.slice(0, 60), sort: last + 1 },
        });
        break;
      }
      case 'rename': {
        const f = this.folderOf(folders, d.id);
        if (!value) throw new BadRequestException('폴더 이름을 적어 주세요.');
        await this.prisma.officeDriveFolder.update({
          where: { id: f.id },
          data: { name: value.slice(0, 60) },
        });
        break;
      }
      case 'lock': {
        if (!exec)
          throw new ForbiddenException(
            '폴더 잠금은 대표 · 총괄만 바꿀 수 있어요.',
          );
        const f = this.folderOf(folders, d.id);
        await this.prisma.officeDriveFolder.update({
          where: { id: f.id },
          data: { locked: !f.locked },
        });
        break;
      }
      case 'up':
      case 'down': {
        const f = this.folderOf(folders, d.id);
        const peers = all.filter((x) => x.parent === f.parent);
        const i = peers.findIndex((x) => x.id === f.id);
        const j = d.action === 'up' ? i - 1 : i + 1;
        if (j < 0 || j >= peers.length) break;
        const order = [...peers];
        [order[i], order[j]] = [order[j], order[i]];
        await this.prisma.$transaction(
          order.map((x, k) =>
            this.prisma.officeDriveFolder.update({
              where: { id: x.id },
              data: { sort: k },
            }),
          ),
        );
        break;
      }
      case 'remove': {
        const f = this.folderOf(folders, d.id);
        const [kids, live] = await Promise.all([
          this.prisma.officeDriveFolder.count({ where: { parent: f.id } }),
          this.prisma.officeDriveAsset.count({
            where: { folder: f.id, deletedAt: null },
          }),
        ]);
        if (kids || live)
          throw new BadRequestException('비어 있는 폴더만 지울 수 있어요.');
        // 휴지통에 있던 파일은 맨 위로 옮겨 둔다 (되살리면 회사 폴더 맨 위에 나온다)
        await this.prisma.officeDriveAsset.updateMany({
          where: { folder: f.id },
          data: { folder: '' },
        });
        await this.prisma.officeDriveFolder.delete({ where: { id: f.id } });
        break;
      }
      case 'trash':
      case 'restore': {
        const a = await this.assetOf(ids, d.id);
        await this.prisma.officeDriveAsset.updateMany({
          where: this.family(a),
          data: { deletedAt: d.action === 'trash' ? new Date() : null },
        });
        break;
      }
      case 'move': {
        const a = await this.assetOf(ids, d.id);
        if (!ids.has(value))
          throw new NotFoundException('옮길 폴더를 찾지 못했어요.');
        const clash = await this.prisma.officeDriveAsset.findFirst({
          where: { folder: value, name: a.name, old: false, deletedAt: null },
        });
        if (clash)
          throw new BadRequestException(
            '옮길 폴더에 같은 이름의 파일이 있어요.',
          );
        await this.prisma.officeDriveAsset.updateMany({
          where: this.family(a),
          data: { folder: value },
        });
        break;
      }
      case 'purge': {
        const a = await this.assetOf(ids, d.id);
        if (!a.deletedAt)
          throw new BadRequestException(
            '휴지통에 있는 파일만 완전히 지울 수 있어요.',
          );
        const rows = await this.prisma.officeDriveAsset.findMany({
          where: this.family(a),
          select: { id: true, fileId: true },
        });
        await this.purge(rows);
        break;
      }
    }
    await this.audit.log({
      actor: u,
      action: `office.cdrive.${d.action}`,
      target: 'OfficeDrive',
      targetId: d.id,
      diff: value ? { value } : undefined,
    });
    return { ok: true };
  }

  /** 파일 올리기. 같은 폴더에 같은 이름이 있으면 새 버전으로 쌓는다 */
  async upload(u: AuthUser, folder: string, name: string, body: Buffer) {
    if (!body.length || body.length > COMPANY_FILE_MAX)
      throw new BadRequestException(
        '빈 파일은 빼고, 파일 하나에 15MB까지 올릴 수 있어요.',
      );
    const { ids } = await this.ctx(u);
    if (!ids.has(folder)) throw new NotFoundException('폴더를 찾지 못했어요.');
    const clean = name.replace(/[\\/]/g, '_').trim().slice(0, 200);
    if (!clean) throw new BadRequestException('파일 이름이 없어요.');
    const f = await this.files.saveBuffer(
      u.id,
      body,
      mimeOf(clean),
      clean,
      'company',
    );
    const prev = await this.prisma.officeDriveAsset.findFirst({
      where: { folder, name: clean, deletedAt: null },
      orderBy: { version: 'desc' },
    });
    await this.prisma.officeDriveAsset.updateMany({
      where: { folder, name: clean },
      data: { old: true },
    });
    const a = await this.prisma.officeDriveAsset.create({
      data: {
        folder,
        name: clean,
        fileId: f.id,
        version: (prev?.version ?? 0) + 1,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'office.cdrive.upload',
      target: 'OfficeDriveAsset',
      targetId: a.id,
    });
    return { id: a.id, version: a.version };
  }

  /** 파일 내려받기 (잠긴 폴더는 대표 · 총괄만) */
  async read(u: AuthUser, id: string) {
    const { ids } = await this.ctx(u);
    const a = await this.assetOf(ids, id);
    const f = await this.files.read(a.fileId);
    if (!f) throw new NotFoundException('저장소에서 파일을 찾지 못했어요.');
    return { body: f.body, mime: f.mime, name: a.name };
  }
}
