import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type AsStatus } from '@prisma/client';
import { warrantyEnd } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { decryptField, encryptField, normalizePhone } from '../common/crypto';
import type { UploadDto } from '../files/files.dto';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AddAsPhotosDto,
  AsPhotoInputDto,
  CreateAsDto,
  ShareAsDto,
  UpdateAsDto,
} from './as.dto';

type Tx = Prisma.TransactionClient;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 고객 페이지에서 올린 파일의 uploadedBy */
const shareUploader = (projectId: string) => `share:${projectId}`;

const include = {
  project: {
    select: {
      id: true,
      name: true,
      status: true,
      endDate: true,
      completedOn: true,
      address: true,
      // 준공 확인을 요청해 둔 준공일 (고객 페이지 하자 보증과 같은 날로 맞춘다)
      completions: {
        where: { status: 'REQUESTED' },
        orderBy: { requestedAt: 'desc' },
        take: 1,
        select: { completedOn: true },
      },
    },
  },
  vendor: { select: { id: true, name: true } },
  photos: {
    include: { file: { select: { id: true, key: true } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.AsTicketInclude;
type Row = Prisma.AsTicketGetPayload<{ include: typeof include }>;

/**
 * A/S (메뉴 as). 접수 → 방문 예정(방문 일시) → 처리 완료 / 취소.
 * - 보증: 준공일(준공 확인한 날, 확인 요청 중이면 요청한 준공일, 없으면 현장 종료일)부터 1년, 설비 · 욕실(방수) 2년. 접수일이 보증 안인지 같이 준다
 * - 처리 비용은 원가 열람 권한(canSeeCost)이 있을 때만 보이고 바뀐다. 연락처는 암호화
 * - 손님은 고객 페이지에서 사진과 함께 접수할 수 있다(접수 경로 '고객 페이지', by 없음)
 */
@Injectable()
export class AsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  private warranty(r: Row) {
    const end = warrantyEnd(
      iso(
        r.project.completedOn ??
          r.project.completions[0]?.completedOn ??
          r.project.endDate,
      ),
      r.trade,
    );
    const on = iso(r.createdAt)!;
    return { end, inWarranty: end ? on <= end : null };
  }

  private async views(u: AuthUser, rows: Row[]) {
    const urls = await this.files.urls(
      rows.flatMap((r) => r.photos.map((p) => p.file)),
    );
    const names = await this.userNames(
      rows.flatMap((r) => [r.assigneeId, r.by]),
    );
    return rows.map(({ photos, reporterPhoneEnc, cost, ...r }) => ({
      ...r,
      reporterPhone: decryptField(reporterPhoneEnc),
      ...(u.canSeeCost ? { cost } : {}),
      assigneeName: r.assigneeId ? (names[r.assigneeId] ?? null) : null,
      byName: r.by ? (names[r.by] ?? null) : null,
      warranty: this.warranty({ ...r, photos, reporterPhoneEnc, cost }),
      photos: photos.map((p) => ({
        id: p.id,
        kind: p.kind,
        fileId: p.fileId,
        url: urls[p.file.id] ?? null,
      })),
    }));
  }

  async list(
    u: AuthUser,
    q: { projectId?: string; status?: string; open?: boolean },
  ) {
    const rows = await this.prisma.asTicket.findMany({
      where: {
        ...(q.projectId ? { projectId: q.projectId } : {}),
        ...(q.status ? { status: q.status as AsStatus } : {}),
        ...(q.open ? { status: { in: ['RECEIVED', 'SCHEDULED'] } } : {}),
      },
      include,
      orderBy: [{ createdAt: 'desc' }],
      take: 1000,
    });
    return this.views(u, rows);
  }

  private async one(u: AuthUser, id: string) {
    const r = await this.prisma.asTicket.findUnique({ where: { id }, include });
    if (!r) throw new NotFoundException('A/S 를 찾지 못했어요.');
    return (await this.views(u, [r]))[0];
  }

  async create(u: AuthUser, d: CreateAsDto) {
    await this.mustProject(d.projectId);
    await this.checkRefs(d.vendorId, d.assigneeId);
    await this.checkFiles(
      (d.photos ?? []).map((p) => p.fileId),
      u.id,
    );
    // 알린 사람을 안 적었으면 현장 고객(없으면 문의 손님)으로 채운다
    let reporterName = d.reporterName?.trim() || null;
    let reporterPhone = d.reporterPhone?.trim() || null;
    if (!reporterName && !reporterPhone) {
      const p = await this.prisma.project.findUnique({
        where: { id: d.projectId },
        select: {
          customerName: true,
          customerPhone: true,
          lead: { select: { name: true, phoneEnc: true } },
        },
      });
      reporterName = p?.customerName || p?.lead?.name || null;
      reporterPhone =
        decryptField(p?.customerPhone) || decryptField(p?.lead?.phoneEnc) || null;
    }
    const t = await this.withNumber((tx, no) =>
      tx.asTicket.create({
        data: {
          no,
          projectId: d.projectId,
          trade: d.trade || null,
          title: d.title.trim(),
          content: d.content?.trim() ?? '',
          source: d.source ?? '전화',
          reporterName: reporterName?.slice(0, 30) ?? null,
          reporterPhoneEnc: reporterPhone
            ? encryptField(normalizePhone(reporterPhone))
            : null,
          status: d.visitAt ? 'SCHEDULED' : 'RECEIVED',
          visitAt: d.visitAt ? new Date(d.visitAt) : null,
          vendorId: d.vendorId || null,
          assigneeId: d.assigneeId || null,
          by: u.id,
          photos: d.photos?.length
            ? {
                create: d.photos.map((p) => ({
                  fileId: p.fileId,
                  kind: p.kind ?? '접수',
                })),
              }
            : undefined,
        },
      }),
    );
    await this.audit.log({
      actor: u,
      action: 'as.create',
      target: 'AsTicket',
      targetId: t.id,
      diff: { no: t.no, projectId: d.projectId, title: t.title },
    });
    return this.one(u, t.id);
  }

  async update(u: AuthUser, id: string, d: UpdateAsDto) {
    const t = await this.prisma.asTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('A/S 를 찾지 못했어요.');
    if (d.cost !== undefined && !u.canSeeCost)
      throw new ForbiddenException(
        '처리 비용은 원가 열람 권한이 있는 사람이 넣어요.',
      );
    await this.checkRefs(d.vendorId, d.assigneeId);
    const visitAt =
      d.visitAt === undefined
        ? t.visitAt
        : d.visitAt
          ? new Date(d.visitAt)
          : null;
    // 방문 일시를 넣으면 접수 → 방문 예정으로 저절로 넘어간다
    let status = d.status ?? t.status;
    if (!d.status && t.status === 'RECEIVED' && visitAt) status = 'SCHEDULED';
    if (status === 'SCHEDULED' && !visitAt)
      throw new BadRequestException('방문 일시를 넣어 주세요.');
    const data: Prisma.AsTicketUncheckedUpdateInput = {
      trade: d.trade === undefined ? undefined : d.trade || null,
      title: d.title?.trim(),
      content: d.content?.trim(),
      source: d.source,
      reporterName:
        d.reporterName === undefined
          ? undefined
          : d.reporterName?.trim() || null,
      reporterPhoneEnc:
        d.reporterPhone === undefined
          ? undefined
          : d.reporterPhone
            ? encryptField(normalizePhone(d.reporterPhone))
            : null,
      visitAt: d.visitAt === undefined ? undefined : visitAt,
      vendorId: d.vendorId === undefined ? undefined : d.vendorId || null,
      assigneeId: d.assigneeId === undefined ? undefined : d.assigneeId || null,
      charged: d.charged,
      cost: d.cost,
      resolution:
        d.resolution === undefined ? undefined : d.resolution?.trim() || null,
    };
    if (status !== t.status) {
      data.status = status;
      data.doneAt = status === 'DONE' ? new Date() : null;
    }
    await this.prisma.asTicket.update({ where: { id }, data });
    const { reporterPhone, ...rest } = d;
    await this.audit.log({
      actor: u,
      action: 'as.update',
      target: 'AsTicket',
      targetId: id,
      diff: {
        ...rest,
        ...(reporterPhone !== undefined ? { reporterPhone: '(변경)' } : {}),
        ...(status !== t.status ? { status, from: t.status } : {}),
      },
    });
    return this.one(u, id);
  }

  async remove(u: AuthUser, id: string) {
    const t = await this.prisma.asTicket.findUnique({
      where: { id },
      include: { photos: { select: { fileId: true } } },
    });
    if (!t) throw new NotFoundException('A/S 를 찾지 못했어요.');
    await this.prisma.asTicket.delete({ where: { id } });
    await this.files.remove(t.photos.map((p) => p.fileId));
    await this.audit.log({
      actor: u,
      action: 'as.delete',
      target: 'AsTicket',
      targetId: id,
      diff: { no: t.no, projectId: t.projectId, title: t.title },
    });
  }

  async addPhotos(u: AuthUser, id: string, d: AddAsPhotosDto) {
    const t = await this.prisma.asTicket.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!t) throw new NotFoundException('A/S 를 찾지 못했어요.');
    await this.checkFiles(
      d.photos.map((p) => p.fileId),
      u.id,
    );
    await this.prisma.asPhoto.createMany({
      data: d.photos.map((p: AsPhotoInputDto) => ({
        ticketId: id,
        fileId: p.fileId,
        kind: p.kind ?? '처리 후',
      })),
    });
    return this.one(u, id);
  }

  async removePhoto(u: AuthUser, id: string, pid: string) {
    const p = await this.prisma.asPhoto.findFirst({
      where: { id: pid, ticketId: id },
    });
    if (!p) throw new NotFoundException('사진을 찾지 못했어요.');
    await this.files.remove([p.fileId]);
    return this.one(u, id);
  }

  /* ── 고객 페이지 ── */

  /** 손님에게 보여 줄 A/S 목록 (업체 · 담당 · 비용 · 연락처 없이) */
  async shareList(projectId: string) {
    const rows = await this.prisma.asTicket.findMany({
      where: { projectId, status: { not: 'CANCELED' } },
      include,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const urls = await this.files.urls(
      rows.flatMap((r) => r.photos.map((p) => p.file)),
    );
    return rows.map((r) => ({
      id: r.id,
      no: r.no,
      title: r.title,
      trade: r.trade,
      status: r.status,
      visitAt: r.visitAt,
      doneAt: r.doneAt,
      resolution: r.resolution,
      createdAt: r.createdAt,
      warranty: this.warranty(r),
      photos: r.photos.map((p) => ({
        id: p.id,
        kind: p.kind,
        url: urls[p.file.id] ?? null,
      })),
    }));
  }

  /** 손님 사진 올릴 자리. 현장마다 1시간에 30장까지 */
  async shareUpload(projectId: string, d: UploadDto) {
    const recent = await this.prisma.fileObject.count({
      where: {
        uploadedBy: shareUploader(projectId),
        createdAt: { gte: new Date(Date.now() - 3600_000) },
      },
    });
    if (recent >= 30)
      throw new BadRequestException(
        '사진을 너무 많이 올렸어요. 잠시 뒤 다시 해 주세요.',
      );
    return this.files.uploadAs(shareUploader(projectId), d, 'as');
  }

  /** 손님 접수. 하루에 5건까지 */
  async shareCreate(projectId: string, d: ShareAsDto) {
    const today = await this.prisma.asTicket.count({
      where: {
        projectId,
        source: '고객 페이지',
        createdAt: { gte: new Date(Date.now() - 24 * 3600_000) },
      },
    });
    if (today >= 5)
      throw new BadRequestException(
        '오늘은 더 접수할 수 없어요. 담당자에게 전화로 알려 주세요.',
      );
    await this.checkFiles(d.photoIds ?? [], shareUploader(projectId));
    const t = await this.withNumber((tx, no) =>
      tx.asTicket.create({
        data: {
          no,
          projectId,
          trade: d.trade || null,
          title: d.title.trim(),
          content: d.content?.trim() ?? '',
          source: '고객 페이지',
          reporterName: d.reporterName?.trim() || null,
          reporterPhoneEnc: d.reporterPhone
            ? encryptField(normalizePhone(d.reporterPhone))
            : null,
          photos: d.photoIds?.length
            ? {
                create: d.photoIds.map((fileId) => ({ fileId, kind: '접수' })),
              }
            : undefined,
        },
      }),
    );
    await this.audit.log({
      actor: null,
      action: 'as.customer_create',
      target: 'AsTicket',
      targetId: t.id,
      diff: { no: t.no, projectId, title: t.title, by: 'customer' },
    });
    return { id: t.id, no: t.no };
  }

  /* ── 내부 ── */

  private async mustProject(id: string) {
    const p = await this.prisma.project.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
  }

  private async checkRefs(
    vendorId?: string | null,
    assigneeId?: string | null,
  ) {
    if (vendorId) {
      const v = await this.prisma.vendor.findUnique({
        where: { id: vendorId },
        select: { id: true },
      });
      if (!v) throw new NotFoundException('협력업체를 찾지 못했어요.');
    }
    if (assigneeId) {
      const x = await this.prisma.user.findUnique({
        where: { id: assigneeId },
        select: { id: true },
      });
      if (!x) throw new NotFoundException('담당자를 찾지 못했어요.');
    }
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

  /** A/S 번호 AS-YYMM-NNN (한국 시간 기준 달마다 001부터) */
  private async withNumber<T>(fn: (tx: Tx, no: string) => Promise<T>) {
    const ym = kstToday().slice(2, 7).replace('-', '');
    const prefix = `AS-${ym}-`;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const last = await tx.asTicket.findFirst({
            where: { no: { startsWith: prefix } },
            orderBy: { no: 'desc' },
            select: { no: true },
          });
          const n = last ? Number(last.no.slice(prefix.length)) + 1 : 1;
          return fn(tx, `${prefix}${String(n).padStart(3, '0')}`);
        });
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
