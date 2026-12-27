import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, ProjectStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { decryptField } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { BillingService, syncDueDates } from './billing.service';
import type { UpdateProjectDto } from './interior.dto';

const optDay = (v: string | null | undefined) =>
  v === undefined
    ? undefined
    : v === null
      ? null
      : new Date(`${v.slice(0, 10)}T00:00:00Z`);

const projectInclude = {
  manager: { select: { id: true, name: true } },
  lead: { select: { id: true, name: true, phoneEnc: true, source: true } },
  estimate: { select: { id: true, no: true, version: true } },
} satisfies Prisma.ProjectInclude;
type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

/** 응답용: 고객 전화번호는 복호화, 암호문은 빼고 */
function view(p: ProjectRow) {
  // 고객 페이지 토큰은 따로(projects/:id/share) 준다
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { lead, shareTokenHash, shareTokenEnc, ...rest } = p;
  return {
    ...rest,
    lead: lead
      ? {
          id: lead.id,
          name: lead.name,
          source: lead.source,
          phone: decryptField(lead.phoneEnc),
        }
      : null,
  };
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
  ) {}

  async list(q: { status?: string; search?: string }) {
    const where: Prisma.ProjectWhereInput = { deletedAt: null };
    if (q.status) where.status = q.status as ProjectStatus;
    const s = q.search?.trim();
    if (s) {
      where.OR = [
        { name: { contains: s, mode: 'insensitive' } },
        { address: { contains: s, mode: 'insensitive' } },
        { lead: { name: { contains: s, mode: 'insensitive' } } },
      ];
    }
    const rows = await this.prisma.project.findMany({
      where,
      include: projectInclude,
      orderBy: [
        { startDate: { sort: 'desc', nulls: 'first' } },
        { createdAt: 'desc' },
      ],
      take: 500,
    });
    const paid = await this.billing.paidByProject(rows.map((r) => r.id));
    return rows.map((r) => ({ ...view(r), paid: paid[r.id] ?? 0 }));
  }

  async get(id: string) {
    const p = await this.prisma.project.findUnique({
      where: { id },
      include: projectInclude,
    });
    if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
    const paid = await this.billing.paidByProject([id]);
    return { ...view(p), paid: paid[id] ?? 0 };
  }

  async update(actor: AuthUser, id: string, d: UpdateProjectDto) {
    if (
      !(await this.prisma.project.findUnique({
        where: { id },
        select: { id: true },
      }))
    ) {
      throw new NotFoundException('현장을 찾지 못했어요.');
    }
    const { contractDate, startDate, endDate, ...rest } = d;
    const p = await this.prisma.project.update({
      where: { id },
      data: {
        ...rest,
        name: rest.name?.trim(),
        contractDate: optDay(contractDate),
        startDate: optDay(startDate),
        endDate: optDay(endDate),
      },
      include: projectInclude,
    });
    // 날짜가 바뀌면 수금 회차 예정일(계약일 · 착공일 · 공사 중간 · 준공 + 3일)을 다시 맞춘다
    if (
      contractDate !== undefined ||
      startDate !== undefined ||
      endDate !== undefined
    )
      await syncDueDates(this.prisma, p);
    await this.audit.log({
      actor,
      action: 'project.update',
      target: 'Project',
      targetId: id,
      diff: d as Prisma.InputJsonValue,
    });
    const paid = await this.billing.paidByProject([id]);
    return { ...view(p), paid: paid[id] ?? 0 };
  }
}
