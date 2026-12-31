import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { LeadStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { CONSOLE_KINDS, type AuthUser } from '../auth/auth.types';
import {
  decryptField,
  encryptField,
  normalizePhone,
  phoneHash,
} from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { createDefaultMilestones } from './billing.service';
import type {
  ConvertLeadDto,
  CreateLeadDto,
  CreateLogDto,
  UpdateLeadDto,
  UpdateLogDto,
} from './interior.dto';

const day = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const optDay = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null ? null : day(v);
const optTime = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null ? null : new Date(v);

const leadInclude = {
  manager: { select: { id: true, name: true } },
  projects: {
    where: { deletedAt: null },
    select: { id: true, name: true, status: true, contractDate: true },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.LeadInclude;
type LeadRow = Prisma.LeadGetPayload<{ include: typeof leadInclude }>;

/**
 * 상담 현장: 계약 전 손님의 채팅 · 고객 페이지를 담으려고 만든 현장 (수플렉스의 '상담중' 프로젝트).
 * 계약일이 없고 상담중 · 견적중 상태인 현장. 계약하면 이 현장을 그대로 계약 현장으로 바꾼다
 */
const CONSULT_STATUS = ['ON_HOLD', 'QUOTING'] as const;
const isConsult = (p: { status: string; contractDate: Date | null }) =>
  !p.contractDate && (CONSULT_STATUS as readonly string[]).includes(p.status);

/** 응답용: 전화번호는 복호화해서 준다(직원이 손님에게 전화해야 한다). 해시는 빼고.
 *  projects 는 계약한 현장만, 상담 현장은 consultProject 로 따로 */
function view(l: LeadRow) {
  const { phoneEnc, phoneHash: _hash, projects, ...rest } = l; // eslint-disable-line @typescript-eslint/no-unused-vars
  const consult = projects.find(isConsult);
  return {
    ...rest,
    phone: decryptField(phoneEnc),
    projects: projects
      .filter((p) => p !== consult)
      .map(({ id, name, status }) => ({ id, name, status })),
    consultProject: consult
      ? { id: consult.id, name: consult.name, status: consult.status }
      : null,
  };
}

/** 현장 이름 기본값: 단지 · 평형 · 손님 이름 */
const siteName = (l: {
  siteName: string | null;
  areaPyeong: number | null;
  name: string;
}) =>
  [l.siteName, l.areaPyeong ? `${l.areaPyeong}평` : '', l.name]
    .filter(Boolean)
    .join(' ');

/** 전화번호 → 암호문 · 해시. 빈 값은 지운다 */
function phoneFields(raw: string | null | undefined) {
  if (raw === undefined) return {};
  const p = raw ? normalizePhone(raw) : '';
  if (!p) return { phoneEnc: null, phoneHash: null };
  return { phoneEnc: encryptField(p), phoneHash: phoneHash(p) };
}

@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: { status?: string; search?: string }) {
    const where: Prisma.LeadWhereInput = {};
    if (q.status) where.status = q.status as LeadStatus;
    const s = q.search?.trim();
    if (s) {
      const digits = s.replace(/\D/g, '');
      where.OR = [
        { name: { contains: s, mode: 'insensitive' } },
        { address: { contains: s, mode: 'insensitive' } },
        { siteName: { contains: s, mode: 'insensitive' } },
        ...(digits.length >= 9
          ? [{ phoneHash: phoneHash(normalizePhone(digits)) }]
          : []),
      ];
    }
    const rows = await this.prisma.lead.findMany({
      where,
      include: leadInclude,
      orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    return rows.map(view);
  }

  async get(id: string) {
    const l = await this.prisma.lead.findUnique({
      where: { id },
      include: {
        ...leadInclude,
        logs: { orderBy: { createdAt: 'desc' } },
        events: { orderBy: { at: 'desc' }, take: 50 },
      },
    });
    if (!l) throw new NotFoundException('문의를 찾지 못했어요.');
    const { logs, events, ...lead } = l;
    // 현장(상담 현장 · 계약 현장)의 상담 탭에서 적은 기록도 같은 상담 기록으로 함께 보여 준다
    const consult = await this.prisma.consultLog.findMany({
      where: { project: { leadId: id, deletedAt: null } },
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: {
        id: true,
        projectId: true,
        kind: true,
        who: true,
        content: true,
        fileIds: true,
        by: true,
        createdAt: true,
      },
    });
    const users = await this.userNames([
      ...logs.map((x) => x.by),
      ...events.map((x) => x.by),
      ...consult.map((x) => x.by),
    ]);
    return {
      ...view(lead),
      consultLogs: consult.map(({ fileIds, by, ...x }) => ({
        ...x,
        photos: fileIds.length,
        byName: by ? (users[by] ?? null) : null,
      })),
      logs: logs.map((x) => ({
        ...x,
        byName: x.by ? (users[x.by] ?? null) : null,
      })),
      events: events.map((x) => ({
        ...x,
        byName: x.by ? (users[x.by] ?? null) : null,
      })),
    };
  }

  /** 담당자로 고를 수 있는 콘솔 계정 */
  managers() {
    return this.prisma.user.findMany({
      where: { kind: { in: [...CONSOLE_KINDS] }, active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async create(actor: AuthUser, d: CreateLeadDto) {
    const l = await this.prisma.lead.create({
      data: {
        name: d.name.trim(),
        ...phoneFields(d.phone),
        address: d.address?.trim() ?? '',
        siteName: d.siteName?.trim() || null,
        areaPyeong: d.areaPyeong,
        budget: d.budget,
        source: d.source ?? '기타',
        receivedAt: d.receivedAt ? day(d.receivedAt) : undefined,
        managerId: d.managerId || null,
        memo: d.memo?.trim() || null,
        preferredStyle: d.preferredStyle || null,
        desiredTiming: d.desiredTiming || null,
      },
      include: leadInclude,
    });
    await this.audit.log({
      actor,
      action: 'lead.create',
      target: 'Lead',
      targetId: l.id,
      diff: { name: l.name, source: l.source },
    });
    return view(l);
  }

  async update(actor: AuthUser, id: string, d: UpdateLeadDto) {
    const before = await this.prisma.lead.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('문의를 찾지 못했어요.');
    const { phone, receivedAt, appointmentAt, ...rest } = d;
    const l = await this.prisma.lead.update({
      where: { id },
      data: {
        ...rest,
        name: rest.name?.trim(),
        ...phoneFields(phone),
        receivedAt: receivedAt ? day(receivedAt) : undefined,
        appointmentAt: optTime(appointmentAt),
      },
      include: leadInclude,
    });
    const events: Prisma.LeadEventCreateManyInput[] = [];
    if (d.status && d.status !== before.status) {
      events.push({
        leadId: id,
        kind: 'status',
        from: before.status,
        to: d.status,
        by: actor.id,
      });
    }
    if (d.managerId !== undefined && d.managerId !== before.managerId) {
      events.push({
        leadId: id,
        kind: 'manager',
        from: before.managerId,
        to: d.managerId,
        by: actor.id,
      });
    }
    if (events.length) await this.prisma.leadEvent.createMany({ data: events });
    await this.audit.log({
      actor,
      action: 'lead.update',
      target: 'Lead',
      targetId: id,
      diff: {
        ...rest,
        ...(phone !== undefined ? { phone: '(변경)' } : {}),
      },
    });
    return view(l);
  }

  async remove(actor: AuthUser, id: string) {
    const l = await this.prisma.lead.findUnique({
      where: { id },
      include: {
        _count: { select: { projects: { where: { deletedAt: null } } } },
      },
    });
    if (!l) throw new NotFoundException('문의를 찾지 못했어요.');
    // 살아 있는 현장이 있으면 막는다. 현장이 모두 휴지통에 있으면 지울 수 있다
    // (휴지통 현장의 문의 · 계약 견적 연결은 비워진다: Project.lead · estimate 는 SetNull)
    if (l._count.projects > 0) {
      throw new BadRequestException(
        '현장으로 전환된 문의는 지울 수 없어요. 현장을 먼저 휴지통으로 보낸 뒤 지워 주세요.',
      );
    }
    await this.prisma.lead.delete({ where: { id } });
    await this.audit.log({
      actor,
      action: 'lead.delete',
      target: 'Lead',
      targetId: id,
      diff: { name: l.name },
    });
  }

  /** 상담 기록 · 일정 추가. 신규 문의에 상담 · 일정이 생기면 '상담 예약'으로 (명세 상태 흐름) */
  async addLog(actor: AuthUser, leadId: string, d: CreateLogDto) {
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundException('문의를 찾지 못했어요.');
    const scheduledAt = d.scheduledAt ? new Date(d.scheduledAt) : null;
    const log = await this.prisma.leadLog.create({
      data: {
        leadId,
        kind: d.kind,
        content: d.content.trim(),
        scheduledAt,
        by: actor.id,
      },
    });
    const data: Prisma.LeadUpdateInput = {};
    if (
      lead.status === 'NEW' &&
      ['VISIT', 'SCHEDULE', 'CALL'].includes(d.kind)
    ) {
      data.status = 'APPOINTMENT';
      await this.prisma.leadEvent.create({
        data: {
          leadId,
          kind: 'status',
          from: 'NEW',
          to: 'APPOINTMENT',
          by: actor.id,
        },
      });
    }
    if (
      lead.status !== 'CONTRACTED' &&
      d.kind === 'SURVEY' &&
      ['NEW', 'APPOINTMENT'].includes(lead.status)
    ) {
      data.status = 'SURVEY';
      await this.prisma.leadEvent.create({
        data: {
          leadId,
          kind: 'status',
          from: lead.status,
          to: 'SURVEY',
          by: actor.id,
        },
      });
    }
    // 다가오는 가장 이른 약속을 카드에 보이게 한다
    if (
      scheduledAt &&
      scheduledAt > new Date() &&
      (!lead.appointmentAt ||
        lead.appointmentAt < new Date() ||
        scheduledAt < lead.appointmentAt)
    ) {
      data.appointmentAt = scheduledAt;
    }
    if (Object.keys(data).length)
      await this.prisma.lead.update({ where: { id: leadId }, data });
    return log;
  }

  async updateLog(leadId: string, logId: string, d: UpdateLogDto) {
    const log = await this.prisma.leadLog.findFirst({
      where: { id: logId, leadId },
    });
    if (!log) throw new NotFoundException('기록을 찾지 못했어요.');
    return this.prisma.leadLog.update({
      where: { id: logId },
      data: {
        content: d.content?.trim(),
        scheduledAt: optTime(d.scheduledAt),
        done: d.done,
      },
    });
  }

  async removeLog(leadId: string, logId: string) {
    const r = await this.prisma.leadLog.deleteMany({
      where: { id: logId, leadId },
    });
    if (!r.count) throw new NotFoundException('기록을 찾지 못했어요.');
  }

  /** 계약 전환: 현장을 만들고 문의를 '계약'으로. 견적(estimateId)을 고르면 그 견적도 '계약'으로 바꾸고 현장에 잇는다. 기본 수금 일정도 만든다. 공정표 자동 생성은 시공 단계에서 붙인다 */
  /**
   * 상담 현장 열기: 채팅 · 고객 페이지는 현장에 달려 있어서, 계약 전 손님도 쓰려면 현장이 있어야 한다.
   * 이미 있으면 그 현장을, 없으면 '상담중' 현장을 만들어 돌려준다
   */
  async consultProject(actor: AuthUser, leadId: string) {
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundException('문의를 찾지 못했어요.');
    const rows = await this.prisma.project.findMany({
      where: { leadId, deletedAt: null },
      select: { id: true, name: true, status: true, contractDate: true },
      orderBy: { createdAt: 'asc' },
    });
    // 이미 계약한 손님은 계약 현장을 그대로 쓴다
    const has = rows.find(isConsult) ?? rows[0];
    if (has) return { id: has.id, name: has.name, status: has.status };
    const p = await this.prisma.project.create({
      data: {
        leadId,
        name: siteName(lead),
        address: lead.address,
        areaPyeong: lead.areaPyeong,
        status: 'ON_HOLD',
        managerId: lead.managerId,
        managerIds: lead.managerId ? [lead.managerId] : [],
        customerName: lead.name,
        customerPhone: lead.phoneEnc,
        source: lead.source,
        expectedAmount: lead.budget,
      },
      select: { id: true, name: true, status: true },
    });
    await this.audit.log({
      actor,
      action: 'lead.consultProject',
      target: 'Project',
      targetId: p.id,
      diff: { leadId },
    });
    return p;
  }

  async convert(actor: AuthUser, leadId: string, d: ConvertLeadDto) {
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundException('문의를 찾지 못했어요.');
    if (d.estimateId) {
      const est = await this.prisma.estimate.findFirst({
        where: { id: d.estimateId, leadId },
        select: { status: true },
      });
      if (!est) throw new NotFoundException('이 손님의 견적이 아니에요.');
      if (est.status === 'CONTRACTED')
        throw new BadRequestException('이미 계약된 견적이에요.');
    }
    // 상담 때 만든 현장이 있으면 새로 만들지 않고 그 현장을 계약 현장으로 바꾼다 (채팅 · 고객 페이지가 그대로 이어진다)
    const consult = (
      await this.prisma.project.findMany({
        where: { leadId, deletedAt: null },
        select: {
          id: true,
          status: true,
          contractDate: true,
          customerName: true,
          customerPhone: true,
        },
        orderBy: { createdAt: 'asc' },
      })
    ).find(isConsult);
    const project = await this.prisma.$transaction(async (tx) => {
      if (d.estimateId) {
        await tx.estimate.update({
          where: { id: d.estimateId },
          data: { status: 'CONTRACTED' },
        });
      }
      const managerId = d.managerId || lead.managerId;
      const data = {
        name: d.name.trim(),
        address: d.address?.trim() ?? lead.address,
        areaPyeong: lead.areaPyeong,
        contractAmount: d.contractAmount,
        contractDate: d.contractDate
          ? day(d.contractDate)
          : day(new Date().toISOString()),
        startDate: optDay(d.startDate),
        endDate: optDay(d.endDate),
        managerId,
        estimateId: d.estimateId || null,
        // 현장 고객 = 문의 손님 (상담 현장에 이미 적어 둔 고객은 그대로)
        customerName: consult?.customerName || lead.name,
        customerPhone: consult?.customerPhone || lead.phoneEnc,
      };
      const p = consult
        ? await tx.project.update({
            where: { id: consult.id },
            data: {
              ...data,
              status: 'CONTRACTED',
              managerIds: managerId ? { set: [managerId] } : undefined,
            },
          })
        : await tx.project.create({ data: { leadId, ...data } });
      // 수금 일정 자동 생성: 계약금 10 · 착공금 30 · 중도금 30 · 잔금 30 (VAT 포함). 상담 현장에 이미 적어 둔 회차가 있으면 그대로 둔다
      if (
        !consult ||
        !(await tx.paymentMilestone.count({ where: { projectId: p.id } }))
      )
        await createDefaultMilestones(tx, p);
      await tx.lead.update({
        where: { id: leadId },
        data: { status: 'CONTRACTED' },
      });
      await tx.leadEvent.create({
        data: {
          leadId,
          kind: 'convert',
          from: lead.status,
          to: 'CONTRACTED',
          by: actor.id,
        },
      });
      return p;
    });
    await this.audit.log({
      actor,
      action: 'lead.convert',
      target: 'Project',
      targetId: project.id,
      diff: {
        leadId,
        name: project.name,
        contractAmount: project.contractAmount,
        estimateId: project.estimateId,
      },
    });
    return project;
  }

  private async userNames(ids: (string | null)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return {} as Record<string, string>;
    const us = await this.prisma.user.findMany({
      where: { id: { in: uniq } },
      select: { id: true, name: true },
    });
    return Object.fromEntries(us.map((u) => [u.id, u.name])) as Record<
      string,
      string
    >;
  }
}
