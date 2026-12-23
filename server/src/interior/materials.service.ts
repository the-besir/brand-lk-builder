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
import type { CreateMaterialDto, UpdateMaterialDto } from './finish.dto';

const include = {
  vendor: { select: { id: true, name: true } },
  photo: { select: { id: true, key: true } },
  _count: { select: { selections: true, estimateItems: true } },
} satisfies Prisma.MaterialInclude;
type Row = Prisma.MaterialGetPayload<{ include: typeof include }>;

/**
 * 마감재 라이브러리 (메뉴 mat). 단가는 VAT 포함 판매 단가, 원가는 원가 열람 권한(canSeeCost)이 있을 때만 보이고 바뀐다.
 * 사진은 비공개 저장소(7일 서명 주소). 지우지 않고 '사용 안 함'으로 숨긴다(현장 선택 기록이 이어져 있다).
 */
@Injectable()
export class MaterialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  private async views(u: AuthUser, rows: Row[]) {
    const urls = await this.files.urls(
      rows.flatMap((r) => (r.photo ? [r.photo] : [])),
    );
    return rows.map(({ photo, cost, _count, ...m }) => ({
      ...m,
      ...(u.canSeeCost ? { cost } : {}),
      used: _count.selections + _count.estimateItems,
      photoUrl: photo ? (urls[photo.id] ?? null) : null,
    }));
  }

  async list(u: AuthUser, q: { category?: string; q?: string; all?: boolean }) {
    const s = q.q?.trim();
    const rows = await this.prisma.material.findMany({
      where: {
        ...(q.category ? { category: q.category } : {}),
        ...(q.all ? {} : { active: true }),
        ...(s
          ? {
              OR: [
                { name: { contains: s, mode: 'insensitive' } },
                { brand: { contains: s, mode: 'insensitive' } },
                { spec: { contains: s, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include,
      orderBy: [{ active: 'desc' }, { category: 'asc' }, { name: 'asc' }],
      take: 2000,
    });
    return this.views(u, rows);
  }

  private async one(u: AuthUser, id: string) {
    const r = await this.prisma.material.findUnique({
      where: { id },
      include,
    });
    if (!r) throw new NotFoundException('마감재를 찾지 못했어요.');
    return (await this.views(u, [r]))[0];
  }

  async create(u: AuthUser, d: CreateMaterialDto) {
    await this.checkVendor(d.vendorId);
    if (d.photoId) await this.checkPhoto(u, d.photoId);
    const m = await this.prisma.material.create({
      data: {
        category: d.category,
        brand: d.brand?.trim() || null,
        name: d.name.trim(),
        spec: d.spec?.trim() || null,
        unit: d.unit?.trim() || '개',
        price: d.price ?? 0,
        cost: u.canSeeCost ? (d.cost ?? null) : null,
        vendorId: d.vendorId || null,
        photoId: d.photoId || null,
        memo: d.memo?.trim() || null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'material.create',
      target: 'Material',
      targetId: m.id,
      diff: { category: m.category, name: m.name, price: m.price },
    });
    return this.one(u, m.id);
  }

  async update(u: AuthUser, id: string, d: UpdateMaterialDto) {
    const before = await this.prisma.material.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('마감재를 찾지 못했어요.');
    if (d.vendorId) await this.checkVendor(d.vendorId);
    const photoChanged =
      d.photoId !== undefined && d.photoId !== before.photoId;
    if (photoChanged && d.photoId) await this.checkPhoto(u, d.photoId);
    await this.prisma.material.update({
      where: { id },
      data: {
        category: d.category,
        brand: d.brand === undefined ? undefined : d.brand?.trim() || null,
        name: d.name?.trim(),
        spec: d.spec === undefined ? undefined : d.spec?.trim() || null,
        unit: d.unit?.trim(),
        price: d.price,
        cost: u.canSeeCost ? d.cost : undefined,
        vendorId: d.vendorId === undefined ? undefined : d.vendorId || null,
        photoId: photoChanged ? d.photoId || null : undefined,
        memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
        active: d.active,
      },
    });
    // 사진을 바꾸거나 지우면 전 사진 파일도 지운다
    if (photoChanged && before.photoId)
      await this.files.remove([before.photoId]);
    const { cost, ...rest } = d;
    await this.audit.log({
      actor: u,
      action: 'material.update',
      target: 'Material',
      targetId: id,
      diff: {
        ...rest,
        ...(cost !== undefined && u.canSeeCost ? { cost } : {}),
      },
    });
    return this.one(u, id);
  }

  private async checkVendor(id?: string | null) {
    if (!id) return;
    const v = await this.prisma.vendor.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!v) throw new NotFoundException('협력업체를 찾지 못했어요.');
  }

  /** 이 사람이 올린 사진이고 아직 아무 데도 안 붙었는지 */
  private async checkPhoto(u: AuthUser, id: string) {
    const f = await this.prisma.fileObject.findUnique({
      where: { id },
      select: {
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
    if (!f)
      throw new BadRequestException(
        '올린 사진을 찾지 못했어요. 다시 올려 주세요.',
      );
    if (
      f.uploadedBy !== u.id ||
      f.sitePhoto ||
      f.expenseFile ||
      f.material ||
      f.asPhoto ||
      f.projectDoc ||
      f.punchPhoto ||
      f.inspectionPhoto ||
      f.designShot ||
      !f.mime.startsWith('image/')
    )
      throw new BadRequestException('이 사진은 붙일 수 없어요.');
  }
}
