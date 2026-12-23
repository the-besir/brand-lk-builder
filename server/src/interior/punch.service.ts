import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PUNCH_CUSTOMER_MAX } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AddPunchPhotosDto,
  CreatePunchDto,
  DonePunchDto,
  SharePunchDto,
  UpdatePunchDto,
} from './punch.dto';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 고객 페이지에서 올린 파일의 uploadedBy (A/S 와 같은 자리) */
const shareUploader = (projectId: string) => `share:${projectId}`;
/** 공사 중(착공 ~ 준공 전): 손님이 손볼 곳을 적을 수 있다 */
const BEFORE = ['STARTED', 'IN_PROGRESS'];

export const include = {
  vendor: { select: { id: true, name: true } },
  photos: {
    include: { file: { select: { id: true, key: true } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.PunchItemInclude;
type Row = Prisma.PunchItemGetPayload<{ include: typeof include }>;

/** 손볼 곳 한 줄 글: "#3 욕실 · 실리콘 재시공" */
export const punchLine = (r: {
  no: number;
  location: string;
  content: string;
}) => `#${r.no} ${r.location ? `${r.location} · ` : ''}${r.content}`;

/** 남은 · 처리 · 늦음(처리 기한 지남) 수 */
export function punchSummary(
  rows: { status: string; dueDate: string | null }[],
  today: string,
) {
  const open = rows.filter((r) => r.status === 'OPEN');
  return {
    total: rows.length,
    open: open.length,
    done: rows.length - open.length,
    late: open.filter((r) => r.dueDate && r.dueDate < today).length,
  };
}

/**
 * 손볼 곳 · 펀치리스트 (현장 '손볼 곳' 탭, 메뉴 proj).
 * 준공 전 점검에서 위치 · 내용 · 공종 · 업체 · 기한 · 사진(전)으로 적고, 처리하면 사진(후) · 메모와 함께 '처리함'으로 바꾼다.
 * - 준공 확인을 요청 · 기록할 때 남은 손볼 곳이 확인서의 '남은 손볼 곳'으로 채워진다
 * - 손님은 준공 전까지 고객 페이지에서 손볼 곳을 적을 수 있고(사진 5장), 진행 상황을 본다(업체 이름은 안 보인다)
 * - 업체에는 '손볼 곳 업체 안내' 문자(MSG punch.vendor)로 그 현장 · 그 업체의 남은 항목을 보낸다
 */
@Injectable()
export class PunchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  async views(rows: Row[]) {
    const urls = await this.files.urls(
      rows.flatMap((r) => r.photos.map((p) => p.file)),
    );
    const ids = [
      ...new Set(
        rows
          .flatMap((r) => [r.createdBy, r.doneBy])
          .filter((x): x is string => !!x),
      ),
    ];
    const users = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true },
        })
      : [];
    const name = (id: string | null) =>
      id ? (users.find((u) => u.id === id)?.name ?? null) : null;
    return rows.map(({ photos, vendor, ...r }) => ({
      ...r,
      dueDate: iso(r.dueDate),
      vendorName: vendor?.name ?? null,
      createdByName: name(r.createdBy),
      doneByName: name(r.doneBy),
      photos: photos.map((p) => ({
        id: p.id,
        kind: p.kind,
        url: urls[p.file.id] ?? null,
      })),
    }));
  }

  private async one(projectId: string, id: string) {
    const r = await this.prisma.punchItem.findFirst({
      where: { id, projectId },
      include,
    });
    if (!r) throw new NotFoundException('손볼 곳을 찾지 못했어요.');
    return r;
  }

  async list(projectId: string) {
    const rows = await this.prisma.punchItem.findMany({
      where: { projectId },
      include,
      orderBy: [{ status: 'desc' }, { no: 'asc' }], // OPEN 먼저
    });
    const items = await this.views(rows);
    return { items, summary: punchSummary(items, kstToday()) };
  }

  /** 준공 확인서 '남은 손볼 곳'에 넣을 줄 */
  async openLines(projectId: string) {
    const rows = await this.prisma.punchItem.findMany({
      where: { projectId, status: 'OPEN' },
      orderBy: { no: 'asc' },
      select: { no: true, location: true, content: true },
    });
    return rows.map(punchLine);
  }

  async create(u: AuthUser, projectId: string, d: CreatePunchDto) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    await this.checkVendor(d.vendorId);
    await this.checkFiles(d.photoIds ?? [], u.id);
    const r = await this.withNo(projectId, (no) =>
      this.prisma.punchItem.create({
        data: {
          projectId,
          no,
          location: d.location?.trim() ?? '',
          trade: d.trade || null,
          vendorId: d.vendorId || null,
          content: d.content.trim(),
          dueDate: d.dueDate ? day(d.dueDate) : null,
          createdBy: u.id,
          photos: d.photoIds?.length
            ? { create: d.photoIds.map((fileId) => ({ fileId, kind: '전' })) }
            : undefined,
        },
      }),
    );
    await this.audit.log({
      actor: u,
      action: 'punch.create',
      target: 'PunchItem',
      targetId: r.id,
      diff: { projectId, no: r.no, content: r.content },
    });
    return this.list(projectId);
  }

  /** 품질 점검에서 '고칠 것'으로 나온 항목을 손볼 곳으로 (번호 · id 를 돌려준다) */
  async fromInspection(
    u: AuthUser,
    projectId: string,
    d: { content: string; trade: string | null; vendorId: string | null },
  ) {
    const r = await this.withNo(projectId, (no) =>
      this.prisma.punchItem.create({
        data: {
          projectId,
          no,
          location: '',
          trade: d.trade,
          vendorId: d.vendorId,
          content: d.content.slice(0, 300),
          createdBy: u.id,
        },
      }),
    );
    await this.audit.log({
      actor: u,
      action: 'punch.create',
      target: 'PunchItem',
      targetId: r.id,
      diff: { projectId, no: r.no, content: r.content, from: 'inspection' },
    });
    return { id: r.id, no: r.no };
  }

  async update(u: AuthUser, projectId: string, id: string, d: UpdatePunchDto) {
    await this.one(projectId, id);
    if (d.vendorId) await this.checkVendor(d.vendorId);
    await this.prisma.punchItem.update({
      where: { id },
      data: {
        location: d.location?.trim(),
        trade: d.trade === undefined ? undefined : d.trade || null,
        vendorId: d.vendorId === undefined ? undefined : d.vendorId || null,
        content: d.content?.trim(),
        dueDate:
          d.dueDate === undefined
            ? undefined
            : d.dueDate
              ? day(d.dueDate)
              : null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'punch.update',
      target: 'PunchItem',
      targetId: id,
      diff: { ...d },
    });
    return this.list(projectId);
  }

  /** 처리함: 처리 후 사진 · 메모 */
  async done(u: AuthUser, projectId: string, id: string, d: DonePunchDto) {
    const r = await this.one(projectId, id);
    if (r.status === 'DONE') throw new BadRequestException('이미 처리했어요.');
    await this.checkFiles(d.photoIds ?? [], u.id);
    await this.prisma.$transaction([
      this.prisma.punchItem.update({
        where: { id },
        data: {
          status: 'DONE',
          doneAt: new Date(),
          doneBy: u.id,
          doneNote: d.note?.trim() || null,
        },
      }),
      this.prisma.punchPhoto.createMany({
        data: (d.photoIds ?? []).map((fileId) => ({
          itemId: id,
          fileId,
          kind: '후',
        })),
      }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'punch.done',
      target: 'PunchItem',
      targetId: id,
      diff: { projectId, no: r.no, note: d.note?.trim() || null },
    });
    return this.list(projectId);
  }

  /** 다시 남음으로 (처리 후 사진은 남긴다) */
  async reopen(u: AuthUser, projectId: string, id: string) {
    const r = await this.one(projectId, id);
    if (r.status !== 'DONE') throw new BadRequestException('남은 항목이에요.');
    await this.prisma.punchItem.update({
      where: { id },
      data: { status: 'OPEN', doneAt: null, doneBy: null, doneNote: null },
    });
    await this.audit.log({
      actor: u,
      action: 'punch.reopen',
      target: 'PunchItem',
      targetId: id,
      diff: { projectId, no: r.no },
    });
    return this.list(projectId);
  }

  async addPhotos(
    u: AuthUser,
    projectId: string,
    id: string,
    d: AddPunchPhotosDto,
  ) {
    const r = await this.one(projectId, id);
    if (r.photos.length + d.photoIds.length > 20)
      throw new BadRequestException('사진은 한 항목에 20장까지예요.');
    await this.checkFiles(d.photoIds, u.id);
    await this.prisma.punchPhoto.createMany({
      data: d.photoIds.map((fileId) => ({ itemId: id, fileId, kind: d.kind })),
    });
    return this.list(projectId);
  }

  async removePhoto(projectId: string, id: string, photoId: string) {
    const r = await this.one(projectId, id);
    const ph = r.photos.find((p) => p.id === photoId);
    if (!ph) throw new NotFoundException('사진을 찾지 못했어요.');
    await this.files.remove([ph.fileId]);
    return this.list(projectId);
  }

  async remove(u: AuthUser, projectId: string, id: string) {
    const r = await this.one(projectId, id);
    await this.prisma.punchItem.delete({ where: { id } });
    await this.files.remove(r.photos.map((p) => p.fileId));
    await this.audit.log({
      actor: u,
      action: 'punch.remove',
      target: 'PunchItem',
      targetId: id,
      diff: { projectId, no: r.no, content: r.content },
    });
    return this.list(projectId);
  }

  /** 업체 안내 문자 재료: 이 항목의 업체가 이 현장에서 맡은 남은 손볼 곳 */
  async vendorItems(itemId: string) {
    const r = await this.prisma.punchItem.findUnique({
      where: { id: itemId },
      select: {
        projectId: true,
        vendorId: true,
        project: { select: { name: true, address: true } },
      },
    });
    if (!r) throw new NotFoundException('손볼 곳을 찾지 못했어요.');
    if (!r.vendorId)
      throw new BadRequestException('이 손볼 곳에 업체를 먼저 정해 주세요.');
    const [vendor, items] = await Promise.all([
      this.prisma.vendor.findUnique({
        where: { id: r.vendorId },
        select: { name: true, contactName: true, phoneEnc: true },
      }),
      this.prisma.punchItem.findMany({
        where: { projectId: r.projectId, vendorId: r.vendorId, status: 'OPEN' },
        orderBy: { no: 'asc' },
        select: { no: true, location: true, content: true, dueDate: true },
      }),
    ]);
    if (!vendor) throw new NotFoundException('협력업체를 찾지 못했어요.');
    if (!items.length)
      throw new BadRequestException('이 업체가 맡은 남은 손볼 곳이 없어요.');
    return {
      projectId: r.projectId,
      project: r.project,
      vendor,
      items: items.map((i) => ({ ...i, dueDate: iso(i.dueDate) })),
    };
  }

  /* ── 고객 페이지 ── */

  /** 손님에게 보일 목록 (업체 · 적은 사람 없이). 없으면 null */
  async forShare(projectId: string) {
    const [rows, p] = await Promise.all([
      this.prisma.punchItem.findMany({
        where: { projectId },
        include,
        orderBy: [{ status: 'desc' }, { no: 'asc' }],
      }),
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { status: true },
      }),
    ]);
    const canAdd = BEFORE.includes(p?.status ?? '');
    if (!rows.length && !canAdd) return null;
    const urls = await this.files.urls(
      rows.flatMap((r) => r.photos.map((ph) => ph.file)),
    );
    const items = rows.map((r) => ({
      id: r.id,
      no: r.no,
      location: r.location,
      content: r.content,
      status: r.status as 'OPEN' | 'DONE',
      source: r.source,
      dueDate: iso(r.dueDate),
      doneAt: r.doneAt?.toISOString() ?? null,
      doneNote: r.doneNote,
      photos: r.photos.map((ph) => ({
        id: ph.id,
        kind: ph.kind,
        url: urls[ph.file.id] ?? null,
      })),
    }));
    return {
      canAdd,
      items,
      summary: punchSummary(items, kstToday()),
    };
  }

  async shareCreate(projectId: string, d: SharePunchDto) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, status: true, managerId: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    if (!BEFORE.includes(p.status))
      throw new BadRequestException(
        '공사 중에만 적을 수 있어요. 준공 뒤에는 A/S 접수로 알려 주세요.',
      );
    const open = await this.prisma.punchItem.count({
      where: { projectId, source: 'customer', status: 'OPEN' },
    });
    if (open >= PUNCH_CUSTOMER_MAX)
      throw new BadRequestException(
        '남은 손볼 곳이 많아요. 담당자에게 전화로 알려 주세요.',
      );
    await this.checkFiles(d.photoIds ?? [], shareUploader(projectId));
    const r = await this.withNo(projectId, (no) =>
      this.prisma.punchItem.create({
        data: {
          projectId,
          no,
          location: d.location?.trim() ?? '',
          content: d.content.trim(),
          source: 'customer',
          photos: d.photoIds?.length
            ? { create: d.photoIds.map((fileId) => ({ fileId, kind: '전' })) }
            : undefined,
        },
      }),
    );
    await this.audit.log({
      actor: null,
      action: 'punch.customer_create',
      target: 'PunchItem',
      targetId: r.id,
      diff: { projectId, no: r.no, content: r.content, by: 'customer' },
    });
    const n = {
      kind: 'punch.customer',
      title: `손님이 손볼 곳을 남겼어요 · ${p.name}`,
      body: punchLine(r),
      link: `/proj/${projectId}?tab=punch`,
    };
    if (p.managerId)
      await this.notifications
        .notifyUsers([p.managerId], n)
        .catch(() => undefined);
    else await this.notifications.notifyAdmins(n).catch(() => undefined);
    return { id: r.id, no: r.no };
  }

  /* ── 내부 ── */

  /** 현장마다 번호 1, 2, 3 … (겹치면 다시) */
  private async withNo<T extends { no: number }>(
    projectId: string,
    fn: (no: number) => Promise<T>,
  ) {
    for (let attempt = 0; ; attempt++) {
      const last = await this.prisma.punchItem.findFirst({
        where: { projectId },
        orderBy: { no: 'desc' },
        select: { no: true },
      });
      try {
        return await fn((last?.no ?? 0) + 1);
      } catch (err) {
        if (
          attempt < 4 &&
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        )
          continue;
        throw err;
      }
    }
  }

  private async checkVendor(id?: string | null) {
    if (!id) return;
    const v = await this.prisma.vendor.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!v) throw new NotFoundException('협력업체를 찾지 못했어요.');
  }

  /** 붙일 사진이 이 사람(또는 이 현장 고객 페이지)이 올린 사진이고 아직 아무 데도 안 붙었는지 */
  private async checkFiles(ids: string[], uploader: string) {
    if (!ids.length) return;
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('같은 사진이 두 번 들어 있어요.');
    const fs = await this.prisma.fileObject.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        uploadedBy: true,
        mime: true,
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
          f.uploadedBy !== uploader ||
          !f.mime.startsWith('image/') ||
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
}
