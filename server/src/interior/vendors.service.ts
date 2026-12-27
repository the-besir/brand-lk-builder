import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, Vendor } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { decryptField, encryptField, normalizePhone } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateVendorDto, UpdateVendorDto } from './expense.dto';
import { VendorReviewService, type VendorScore } from './vendor-review.service';

/** 진행 현장으로 세는 상태 */
const ACTIVE = ['CONTRACTED', 'STARTED', 'IN_PROGRESS'] as const;

/**
 * 협력업체 (메뉴 vend). 전화번호는 암호화해 두고 풀어서 준다(현장에서 전화해야 한다).
 * 계좌는 원가 열람 권한(canSeeCost)이 있을 때만 풀어서 주고, 없으면 hasBankAccount 만 준다.
 */
@Injectable()
export class VendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly reviews: VendorReviewService,
  ) {}

  private view(
    u: AuthUser,
    v: Vendor,
    activeProjects = 0,
    score: VendorScore | null = null,
  ) {
    const { phoneEnc, bankAccountEnc, ...rest } = v;
    return {
      ...rest,
      phone: decryptField(phoneEnc),
      hasBankAccount: !!bankAccountEnc,
      ...(u.canSeeCost ? { bankAccount: decryptField(bankAccountEnc) } : {}),
      activeProjects,
      score,
    };
  }

  /** 목록. 진행 현장 수 = 진행 현장 중 이 업체가 공정표 · 지출에 나온 현장 수 */
  async list(u: AuthUser, q: { trade?: string; all?: boolean }) {
    const rows = await this.prisma.vendor.findMany({
      where: {
        ...(q.trade ? { trade: q.trade } : {}),
        ...(q.all ? {} : { active: true }),
      },
      orderBy: [{ active: 'desc' }, { trade: 'asc' }, { name: 'asc' }],
    });
    const ids = rows.map((r) => r.id);
    const [counts, scores] = await Promise.all([
      this.activeProjectCounts(ids),
      this.reviews.scores(ids),
    ]);
    return rows.map((v) =>
      this.view(u, v, counts[v.id] ?? 0, scores.get(v.id) ?? null),
    );
  }

  /** 공정표 · 지출 화면의 업체 고르기용 (이름 · 공종만) */
  options() {
    return this.prisma.vendor.findMany({
      where: { active: true },
      select: { id: true, name: true, trade: true },
      orderBy: [{ trade: 'asc' }, { name: 'asc' }],
    });
  }

  async create(u: AuthUser, d: CreateVendorDto) {
    const v = await this.prisma.vendor.create({
      data: {
        name: d.name.trim(),
        trade: d.trade,
        contactName: d.contactName?.trim() || null,
        phoneEnc: d.phone ? encryptField(normalizePhone(d.phone)) : null,
        rating: d.rating ?? 4,
        bankAccountEnc:
          u.canSeeCost && d.bankAccount?.trim()
            ? encryptField(d.bankAccount.trim())
            : null,
        memo: d.memo?.trim() || null,
        payTerm: d.payTerm ?? null,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'vendor.create',
      target: 'Vendor',
      targetId: v.id,
      diff: { name: v.name, trade: v.trade },
    });
    return this.view(u, v);
  }

  /** 고치기. 계좌는 원가 열람 권한이 있을 때만 바꾼다(없으면 보낸 값은 무시) */
  async update(u: AuthUser, id: string, d: UpdateVendorDto) {
    const before = await this.prisma.vendor.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('협력업체를 찾지 못했어요.');
    const data: Prisma.VendorUpdateInput = {
      name: d.name?.trim(),
      trade: d.trade,
      contactName:
        d.contactName === undefined ? undefined : d.contactName?.trim() || null,
      rating: d.rating,
      memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
      active: d.active,
      payTerm: d.payTerm,
    };
    if (d.phone !== undefined)
      data.phoneEnc = d.phone ? encryptField(normalizePhone(d.phone)) : null;
    if (d.bankAccount !== undefined && u.canSeeCost)
      data.bankAccountEnc = d.bankAccount?.trim()
        ? encryptField(d.bankAccount.trim())
        : null;
    const v = await this.prisma.vendor.update({ where: { id }, data });
    // 이름이 바뀌면 공정표의 업체 이름도 맞춘다
    if (d.name && d.name.trim() !== before.name)
      await this.prisma.scheduleTask.updateMany({
        where: { vendorId: id },
        data: { vendor: v.name },
      });
    const { phone, bankAccount, ...rest } = d;
    await this.audit.log({
      actor: u,
      action: 'vendor.update',
      target: 'Vendor',
      targetId: id,
      diff: {
        ...rest,
        ...(phone !== undefined ? { phone: '(변경)' } : {}),
        ...(bankAccount !== undefined && u.canSeeCost
          ? { bankAccount: '(변경)' }
          : {}),
      },
    });
    const [counts, scores] = await Promise.all([
      this.activeProjectCounts([id]),
      this.reviews.scores([id]),
    ]);
    return this.view(u, v, counts[id] ?? 0, scores.get(id) ?? null);
  }

  private async activeProjectCounts(ids: string[]) {
    if (!ids.length) return {} as Record<string, number>;
    const [tasks, exps] = await Promise.all([
      this.prisma.scheduleTask.findMany({
        where: {
          vendorId: { in: ids },
          project: { status: { in: [...ACTIVE] } },
        },
        select: { vendorId: true, projectId: true },
        distinct: ['vendorId', 'projectId'],
      }),
      this.prisma.expense.findMany({
        where: {
          vendorId: { in: ids },
          project: { status: { in: [...ACTIVE] } },
        },
        select: { vendorId: true, projectId: true },
        distinct: ['vendorId', 'projectId'],
      }),
    ]);
    const sets = new Map<string, Set<string>>();
    for (const x of [...tasks, ...exps]) {
      if (!x.vendorId || !x.projectId) continue;
      const s = sets.get(x.vendorId) ?? new Set<string>();
      s.add(x.projectId);
      sets.set(x.vendorId, s);
    }
    return Object.fromEntries(
      [...sets.entries()].map(([k, s]) => [k, s.size]),
    ) as Record<string, number>;
  }
}
