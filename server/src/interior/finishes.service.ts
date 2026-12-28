import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { MATERIAL_TRADE } from '@the-besir/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { finishOrderIndex, isRound } from '../work/deal/deal-lines';
import type {
  CreateFinishDto,
  OrderFinishDto,
  UpdateFinishDto,
} from './finish.dto';

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

const include = {
  material: {
    select: {
      id: true,
      brand: true,
      price: true,
      cost: true,
      vendorId: true,
      active: true,
      photo: { select: { id: true, key: true } },
    },
  },
  expense: { select: { id: true, status: true } },
} satisfies Prisma.FinishSelectionInclude;
type Row = Prisma.FinishSelectionGetPayload<{ include: typeof include }>;

/**
 * 현장 마감재 선택 (현장 상세 '마감재' 탭, 메뉴 proj).
 * 공간마다 마감재를 후보로 올리고 → 손님이 고르면 고객 확정 → 발주 요청(지출)으로 넘긴다.
 * 이름 · 사양은 고를 때 값을 남긴다(라이브러리가 나중에 바뀌어도 손님과 정한 내용은 그대로).
 */
@Injectable()
export class FinishesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  /**
   * 화면에 줄 모양: 라이브러리 값 + 덧붙인 값(브랜드 · 모델 · 치수 · 직접 붙인 사진, DealFinishExtra)
   * + 발주 탭에서 이 마감재가 있는 자리
   */
  private async views(u: AuthUser, projectId: string, rows: Row[]) {
    const [xs, exps] = await Promise.all([
      this.prisma.dealFinishExtra.findMany({ where: { projectId } }),
      this.prisma.expense.findMany({
        where: { projectId },
        orderBy: [{ createdAt: 'asc' }],
        select: { id: true, item: true, status: true, lines: true },
      }),
    ]);
    const ex = new Map(xs.map((x) => [x.finishId, x]));
    const idx = finishOrderIndex(exps.filter(isRound));
    const ownIds = xs.flatMap((x) => (x.photoId ? [x.photoId] : []));
    const owns = ownIds.length
      ? await this.prisma.fileObject.findMany({
          where: { id: { in: ownIds } },
          select: { id: true, key: true },
        })
      : [];
    const urls = await this.files.urls([
      ...rows.flatMap((r) => (r.material?.photo ? [r.material.photo] : [])),
      ...owns,
    ]);
    return rows.map(({ material, ...f }) => {
      const x = ex.get(f.id);
      const own = x?.photoId ? (urls[x.photoId] ?? null) : null;
      const lib = material?.photo ? (urls[material.photo.id] ?? null) : null;
      const o = idx.get(f.id);
      return {
        ...f,
        material: material
          ? {
              id: material.id,
              brand: material.brand,
              price: material.price,
              ...(u.canSeeCost ? { cost: material.cost } : {}),
              vendorId: material.vendorId,
              active: material.active,
            }
          : null,
        brand: x?.brand || material?.brand || null,
        model: x?.model || null,
        w: x?.w ?? null,
        d: x?.d ?? null,
        h: x?.h ?? null,
        ownPhoto: !!own,
        photoUrl: own ?? lib,
        order:
          o ??
          (f.expense
            ? {
                expenseId: f.expense.id,
                status: f.expense.status,
                state: f.expense.status === 'REQUESTED' ? 'WAIT' : 'DONE',
              }
            : null),
      };
    });
  }

  async list(u: AuthUser, projectId: string) {
    await this.project(projectId);
    const rows = await this.prisma.finishSelection.findMany({
      where: { projectId },
      include,
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
    });
    return this.views(u, projectId, rows);
  }

  async add(u: AuthUser, projectId: string, d: CreateFinishDto) {
    await this.project(projectId);
    const m = d.materialId
      ? await this.prisma.material.findUnique({ where: { id: d.materialId } })
      : null;
    if (d.materialId && !m)
      throw new NotFoundException('마감재를 찾지 못했어요.');
    const name = d.name?.trim() || m?.name;
    if (!name)
      throw new BadRequestException(
        '마감재 이름을 적거나 라이브러리에서 골라 주세요.',
      );
    const category = d.category ?? m?.category;
    if (!category) throw new BadRequestException('분류를 골라 주세요.');
    const last = await this.prisma.finishSelection.findFirst({
      where: { projectId },
      orderBy: { sort: 'desc' },
      select: { sort: true },
    });
    const f = await this.prisma.finishSelection.create({
      data: {
        projectId,
        sort: (last?.sort ?? -1) + 1,
        space: d.space.trim(),
        category,
        materialId: m?.id ?? null,
        name,
        spec: d.spec !== undefined ? d.spec.trim() || null : (m?.spec ?? null),
        qty: d.qty ?? null,
        unit: d.unit?.trim() || m?.unit || null,
        note: d.note?.trim() || null,
        by: u.id,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'finish.create',
      target: 'FinishSelection',
      targetId: f.id,
      diff: { projectId, space: f.space, name: f.name },
    });
    return this.list(u, projectId);
  }

  async update(u: AuthUser, projectId: string, id: string, d: UpdateFinishDto) {
    const f = await this.row(projectId, id);
    if (d.status && f.status === 'ORDERED' && f.expenseId)
      throw new BadRequestException(
        '발주된 마감재예요. 상태를 되돌리려면 발주 · 지출에서 그 건을 먼저 지워 주세요.',
      );
    let materialData: Prisma.FinishSelectionUncheckedUpdateInput = {};
    if (d.materialId !== undefined && d.materialId !== f.materialId) {
      if (d.materialId) {
        const m = await this.prisma.material.findUnique({
          where: { id: d.materialId },
        });
        if (!m) throw new NotFoundException('마감재를 찾지 못했어요.');
        // 라이브러리 품목을 바꾸면 이름 · 사양 · 단위도 그 품목 것으로 (따로 보낸 값이 있으면 그 값)
        materialData = {
          materialId: m.id,
          category: d.category ?? m.category,
          name: d.name?.trim() || m.name,
          spec: d.spec !== undefined ? d.spec?.trim() || null : m.spec,
          unit: d.unit !== undefined ? d.unit?.trim() || null : m.unit,
        };
      } else materialData = { materialId: null };
    }
    await this.prisma.finishSelection.update({
      where: { id },
      data: {
        space: d.space?.trim(),
        category: d.category,
        name: d.name?.trim(),
        spec: d.spec === undefined ? undefined : d.spec?.trim() || null,
        qty: d.qty,
        unit: d.unit === undefined ? undefined : d.unit?.trim() || null,
        note: d.note === undefined ? undefined : d.note?.trim() || null,
        sort: d.sort,
        ...materialData,
        ...(d.status && d.status !== f.status
          ? {
              status: d.status,
              confirmedAt: d.status === 'CONFIRMED' ? new Date() : null,
            }
          : {}),
      },
    });
    await this.audit.log({
      actor: u,
      action: 'finish.update',
      target: 'FinishSelection',
      targetId: id,
      diff: { ...d, ...(d.status ? { from: f.status } : {}) },
    });
    return this.list(u, projectId);
  }

  async remove(u: AuthUser, projectId: string, id: string) {
    const f = await this.row(projectId, id);
    if (f.expenseId)
      throw new BadRequestException(
        '발주된 마감재예요. 발주 · 지출에서 그 건을 먼저 지워 주세요.',
      );
    await this.prisma.finishSelection.delete({ where: { id } });
    await this.audit.log({
      actor: u,
      action: 'finish.delete',
      target: 'FinishSelection',
      targetId: id,
      diff: { projectId, space: f.space, name: f.name, status: f.status },
    });
    return this.list(u, projectId);
  }

  /**
   * 계약 견적에서 불러오기: 견적에 라이브러리로 넣은 줄을 후보로 올린다.
   * 같은 공간 · 같은 품목이 이미 있으면 건너뛴다(여러 번 눌러도 겹치지 않게).
   */
  async importFromEstimate(u: AuthUser, projectId: string) {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { estimateId: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    if (!p.estimateId)
      throw new BadRequestException('이 현장에 이어진 계약 견적이 없어요.');
    const [items, existing, last] = await Promise.all([
      this.prisma.estimateItem.findMany({
        where: { estimateId: p.estimateId, materialId: { not: null } },
        orderBy: { sort: 'asc' },
        include: { material: true },
      }),
      this.prisma.finishSelection.findMany({
        where: { projectId },
        select: { space: true, materialId: true },
      }),
      this.prisma.finishSelection.findFirst({
        where: { projectId },
        orderBy: { sort: 'desc' },
        select: { sort: true },
      }),
    ]);
    const have = new Set(existing.map((x) => `${x.space}|${x.materialId}`));
    let sort = (last?.sort ?? -1) + 1;
    const data: Prisma.FinishSelectionCreateManyInput[] = [];
    for (const it of items) {
      if (!it.material) continue;
      const key = `${it.space}|${it.materialId}`;
      if (have.has(key)) continue;
      have.add(key);
      data.push({
        projectId,
        sort: sort++,
        space: it.space,
        category: it.material.category,
        materialId: it.material.id,
        name: it.material.name,
        spec: it.material.spec,
        qty: it.qty,
        unit: it.unit,
        by: u.id,
      });
    }
    if (data.length) await this.prisma.finishSelection.createMany({ data });
    await this.audit.log({
      actor: u,
      action: 'finish.import',
      target: 'Project',
      targetId: projectId,
      diff: { estimateId: p.estimateId, added: data.length },
    });
    return { added: data.length, list: await this.list(u, projectId) };
  }

  /** 고객 확정한 마감재를 발주 요청(지출)으로 넘긴다. 발주 · 지출 쓰기 권한이 있어야 한다 */
  async order(u: AuthUser, projectId: string, id: string, d: OrderFinishDto) {
    if (u.access.exp !== 'WRITE')
      throw new ForbiddenException(
        '발주는 발주 · 지출 메뉴 쓰기 권한이 있어야 해요.',
      );
    const f = await this.row(projectId, id);
    // 발주했다가 지출을 지운 건(ORDERED, 지출 없음)은 다시 발주할 수 있다
    if (f.status === 'CANDIDATE' || f.expenseId)
      throw new BadRequestException(
        f.expenseId
          ? '이미 발주 요청한 마감재예요.'
          : '고객 확정한 마감재만 발주할 수 있어요.',
      );
    if (d.vendorId) {
      const v = await this.prisma.vendor.findUnique({
        where: { id: d.vendorId },
        select: { id: true },
      });
      if (!v) throw new NotFoundException('협력업체를 찾지 못했어요.');
    }
    const qty = f.qty != null ? ` ${f.qty}${f.unit ?? ''}` : '';
    const item = `${f.name}${f.spec ? ` ${f.spec}` : ''}${qty}`.slice(0, 100);
    const e = await this.prisma.$transaction(async (tx) => {
      const e = await tx.expense.create({
        data: {
          projectId,
          date: day(kstToday()),
          trade: MATERIAL_TRADE[f.category] ?? '기타·관리',
          vendorId: d.vendorId || null,
          item,
          amount: d.amount,
          status: 'REQUESTED',
          needBy: d.needBy ? day(d.needBy) : null,
          memo: d.memo?.trim() || `마감재 (${f.space})`,
          requestedBy: u.id,
        },
      });
      await tx.finishSelection.update({
        where: { id },
        data: { status: 'ORDERED', expenseId: e.id },
      });
      return e;
    });
    await this.audit.log({
      actor: u,
      action: 'finish.order',
      target: 'FinishSelection',
      targetId: id,
      diff: { projectId, expenseId: e.id, item, amount: d.amount },
    });
    return this.list(u, projectId);
  }

  private async project(id: string) {
    const p = await this.prisma.project.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
  }

  private async row(projectId: string, id: string) {
    const f = await this.prisma.finishSelection.findFirst({
      where: { id, projectId },
    });
    if (!f) throw new NotFoundException('마감재 선택을 찾지 못했어요.');
    return f;
  }
}
