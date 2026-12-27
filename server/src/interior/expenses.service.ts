import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ExpenseStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { FilesService } from '../files/files.service';
import { BudgetService } from './budget.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AddExpenseFilesDto,
  CreateExpenseDto,
  ExpenseFileInputDto,
  UpdateExpenseDto,
} from './expense.dto';

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const kstToday = () =>
  new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

export const include = {
  project: { select: { id: true, name: true, status: true } },
  vendor: { select: { id: true, name: true } },
  files: {
    include: {
      file: { select: { id: true, key: true, name: true, mime: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.ExpenseInclude;
type Row = Prisma.ExpenseGetPayload<{ include: typeof include }>;

/**
 * 발주 · 지출 (메뉴 exp). 발주 요청 → 발주 완료 → 입고 → 결제 완료.
 * - 금액: 원가 열람 권한(canSeeCost)이 없으면 자기가 요청한 건만 보인다(명세: 직원 모드에서 지출 금액 숨김)
 * - 결제 완료로 바꾸기 · 결제 완료 건 고치기 · 지우기는 원가 열람 권한이 있어야 한다(돈이 나간 기록)
 * - 첨부(영수증 · 세금계산서)는 비공개 저장소, 볼 때 7일 서명 주소
 */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly budget: BudgetService,
  ) {}

  private canSeeAmount(u: AuthUser, e: { requestedBy: string | null }) {
    return u.canSeeCost || e.requestedBy === u.id;
  }

  async views(u: AuthUser, rows: Row[]) {
    const urls = await this.files.urls(
      rows.flatMap((r) => r.files.map((f) => f.file)),
    );
    const users = await this.userNames(rows.map((r) => r.requestedBy));
    return rows.map(({ files, ...e }) => ({
      ...e,
      amount: this.canSeeAmount(u, e) ? e.amount : null,
      lines: Array.isArray(e.lines)
        ? (e.lines as { cost?: number }[]).map((l) => ({
            ...l,
            cost: this.canSeeAmount(u, e) ? l.cost : null,
          }))
        : null,
      requestedByName: e.requestedBy ? (users[e.requestedBy] ?? null) : null,
      files: files.map((f) => ({
        id: f.id,
        kind: f.kind,
        fileId: f.fileId,
        name: f.file.name,
        mime: f.file.mime,
        url: urls[f.file.id] ?? null,
      })),
    }));
  }

  async list(
    u: AuthUser,
    q: {
      projectId?: string;
      status?: string;
      vendorId?: string;
      from?: string;
      to?: string;
    },
  ) {
    const where: Prisma.ExpenseWhereInput = {
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.status ? { status: q.status as ExpenseStatus } : {}),
      ...(q.vendorId ? { vendorId: q.vendorId } : {}),
      ...(q.from || q.to
        ? {
            date: {
              ...(q.from ? { gte: day(q.from) } : {}),
              ...(q.to ? { lte: day(q.to) } : {}),
            },
          }
        : {}),
    };
    const rows = await this.prisma.expense.findMany({
      where,
      include,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });
    return this.views(u, rows);
  }

  private async one(u: AuthUser, id: string) {
    const r = await this.prisma.expense.findUnique({ where: { id }, include });
    if (!r) throw new NotFoundException('지출을 찾지 못했어요.');
    return (await this.views(u, [r]))[0];
  }

  async create(u: AuthUser, d: CreateExpenseDto) {
    const p = await this.prisma.project.findUnique({
      where: { id: d.projectId },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const status = d.status ?? 'REQUESTED';
    if (status === 'PAID' && !u.canSeeCost)
      throw new ForbiddenException(
        '결제 완료는 원가 열람 권한이 있는 사람이 표시해요.',
      );
    await this.checkVendor(d.vendorId);
    await this.checkFiles(u, d.files ?? []);
    const e = await this.prisma.expense.create({
      data: {
        projectId: d.projectId,
        date: day(d.date ?? kstToday()),
        trade: d.trade,
        vendorId: d.vendorId || null,
        item: d.item.trim(),
        amount: d.amount,
        status,
        paidAt: status === 'PAID' ? day(d.date ?? kstToday()) : null,
        needBy: d.needBy ? day(d.needBy) : null,
        memo: d.memo?.trim() || null,
        requestedBy: u.id,
        files: d.files?.length
          ? {
              create: d.files.map((f) => ({
                fileId: f.fileId,
                kind: f.kind ?? '영수증',
              })),
            }
          : undefined,
      },
    });
    await this.audit.log({
      actor: u,
      action: 'expense.create',
      target: 'Expense',
      targetId: e.id,
      diff: { projectId: d.projectId, item: e.item, amount: e.amount, status },
    });
    await this.budget.check(d.projectId);
    return this.one(u, e.id);
  }

  async update(u: AuthUser, id: string, d: UpdateExpenseDto) {
    const e = await this.prisma.expense.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('지출을 찾지 못했어요.');
    if (e.status === 'PAID' && !u.canSeeCost)
      throw new ForbiddenException(
        '결제 완료된 지출은 원가 열람 권한이 있는 사람이 고쳐요.',
      );
    if (d.status === 'PAID' && !u.canSeeCost)
      throw new ForbiddenException(
        '결제 완료는 원가 열람 권한이 있는 사람이 표시해요.',
      );
    if (d.amount !== undefined && !this.canSeeAmount(u, e))
      throw new ForbiddenException(
        '다른 사람이 요청한 지출의 금액은 고칠 수 없어요.',
      );
    if (d.vendorId) await this.checkVendor(d.vendorId);
    const data: Prisma.ExpenseUncheckedUpdateInput = {
      date: d.date ? day(d.date) : undefined,
      trade: d.trade,
      vendorId: d.vendorId === undefined ? undefined : d.vendorId || null,
      item: d.item?.trim(),
      amount: d.amount,
      needBy:
        d.needBy === undefined ? undefined : d.needBy ? day(d.needBy) : null,
      method: d.method,
      memo: d.memo === undefined ? undefined : d.memo?.trim() || null,
      payDue:
        d.payDue === undefined ? undefined : d.payDue ? day(d.payDue) : null,
    };
    if (d.status && d.status !== e.status) {
      data.status = d.status;
      if (d.status === 'PAID') data.paidAt = day(d.paidAt ?? kstToday());
      else data.paidAt = null; // 결제 완료를 되돌리면 결제일도 지운다
    } else if (d.paidAt && e.status === 'PAID') {
      data.paidAt = day(d.paidAt);
    }
    await this.prisma.expense.update({ where: { id }, data });
    await this.audit.log({
      actor: u,
      action: 'expense.update',
      target: 'Expense',
      targetId: id,
      diff: {
        ...d,
        ...(d.status ? { from: e.status } : {}),
      },
    });
    if ((d.amount !== undefined || d.trade !== undefined) && e.projectId)
      await this.budget.check(e.projectId);
    return this.one(u, id);
  }

  async remove(u: AuthUser, id: string) {
    const e = await this.prisma.expense.findUnique({
      where: { id },
      include: { files: { select: { fileId: true } } },
    });
    if (!e) throw new NotFoundException('지출을 찾지 못했어요.');
    if (e.status === 'PAID' && !u.canSeeCost)
      throw new ForbiddenException(
        '결제 완료된 지출은 원가 열람 권한이 있는 사람이 지워요.',
      );
    if (!u.canSeeCost && e.requestedBy !== u.id)
      throw new ForbiddenException('다른 사람이 요청한 지출은 지울 수 없어요.');
    await this.prisma.expense.delete({ where: { id } });
    await this.files.remove(e.files.map((f) => f.fileId));
    await this.audit.log({
      actor: u,
      action: 'expense.delete',
      target: 'Expense',
      targetId: id,
      diff: {
        projectId: e.projectId,
        item: e.item,
        amount: e.amount,
        status: e.status,
      },
    });
    if (e.projectId) await this.budget.check(e.projectId);
  }

  async addFiles(u: AuthUser, id: string, d: AddExpenseFilesDto) {
    const e = await this.prisma.expense.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!e) throw new NotFoundException('지출을 찾지 못했어요.');
    await this.checkFiles(u, d.files);
    await this.prisma.expenseFile.createMany({
      data: d.files.map((f) => ({
        expenseId: id,
        fileId: f.fileId,
        kind: f.kind ?? '영수증',
      })),
    });
    return this.one(u, id);
  }

  async removeFile(u: AuthUser, id: string, fid: string) {
    const f = await this.prisma.expenseFile.findFirst({
      where: { id: fid, expenseId: id },
    });
    if (!f) throw new NotFoundException('첨부를 찾지 못했어요.');
    await this.files.remove([f.fileId]);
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

  /** 붙일 파일이 이 사람이 올린 것이고 아직 아무 데도 안 붙었는지 */
  async checkFiles(u: AuthUser, files: ExpenseFileInputDto[]) {
    if (!files.length) return;
    const ids = files.map((f) => f.fileId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('같은 파일이 두 번 들어 있어요.');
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
        '올린 파일을 찾지 못했어요. 다시 올려 주세요.',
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
      throw new BadRequestException('이 파일은 붙일 수 없어요.');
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
