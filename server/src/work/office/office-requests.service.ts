import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import type { Approval, Prisma } from '@prisma/client';
import { ApprovalsService } from '../../approvals/approvals.service';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { day } from '../work-lib';
import { LEAVE_APPROVAL } from './office.service';
import { OfficePeople } from './office-people';
import { REQUEST_KINDS, type StaffRequestDto } from './office.dto';

const LABEL = { leave: '연차', purchase: '구매', issue: '증빙 발행' } as const;
const KIND_OF = (k: string) => `office.${k}`;
const LEAVE_TAG: Record<number, string> = {
  1: '연차',
  0.5: '반차',
  0.25: '반반차',
};

interface LeavePayload {
  kind: 'leave';
  date: string;
  item: string;
  days: number;
  /** 사무실 달력에서 등록한 연차 (그대로 일정이 된다) */
  event?: Record<string, unknown> & {
    date: string;
    endDate: string | null;
    repeatUntil: string | null;
  };
}

/**
 * 직원 승인 요청 (연차 · 구매 · 증빙 발행). 승인 기록(Approval)에 office.<종류> 로 쌓이고, 사무실 > 직원 승인에서 대표 · 총괄이 처리한다.
 * 승인되면: 연차는 팀 일정이 되고, 구매 · 증빙은 승인 기록만 남긴다(실제 발행 · 결제 없음).
 */
@Injectable()
export class OfficeRequestsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly people: OfficePeople,
  ) {}

  onModuleInit() {
    this.approvals.registerHandler(LEAVE_APPROVAL, (a) => this.leaveToEvent(a));
    this.approvals.registerHandler(KIND_OF('purchase'), () =>
      Promise.resolve({ recorded: true }),
    );
    this.approvals.registerHandler(KIND_OF('issue'), () =>
      Promise.resolve({ recorded: true }),
    );
  }

  /** 승인된 연차 → 팀 일정 */
  private async leaveToEvent(a: Approval) {
    const p = a.payload as unknown as LeavePayload;
    const e = p.event;
    const tag = LEAVE_TAG[p.days] ?? '연차';
    const who = a.requestedBy ? [a.requestedBy] : [];
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
    const data: Prisma.OfficeEventUncheckedCreateInput = e
      ? {
          title: str(e.title) ?? p.item,
          date: day(e.date),
          endDate: e.endDate ? day(e.endDate) : null,
          time: null,
          assigneeIds: Array.isArray(e.assigneeIds)
            ? (e.assigneeIds as string[])
            : who,
          allStaff: e.allStaff === true,
          tag: str(e.tag) ?? tag,
          leaveDays: typeof e.leaveDays === 'number' ? e.leaveDays : p.days,
          memo: str(e.memo),
          projectId: str(e.projectId),
          place: str(e.place),
          repeat: str(e.repeat),
          repeatUntil: e.repeatUntil ? day(e.repeatUntil) : null,
          isPrivate: e.isPrivate === true,
          by: a.requestedBy,
          refType: 'request',
          refId: a.id,
        }
      : {
          title: p.item,
          date: day(p.date),
          assigneeIds: who,
          tag,
          leaveDays: p.days,
          by: a.requestedBy,
          refType: 'request',
          refId: a.id,
        };
    const ev = await this.prisma.officeEvent.create({ data });
    return { eventId: ev.id };
  }

  async list(u: AuthUser) {
    const [boss, conf] = await Promise.all([
      this.people.exec(u),
      this.people.requestConf(),
    ]);
    const rows = await this.prisma.approval.findMany({
      where: {
        kind: { in: REQUEST_KINDS.map(KIND_OF) },
        ...(boss ? {} : { requestedBy: u.id }),
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    return {
      boss,
      enabled: conf.enabled,
      kinds: conf.kinds,
      rows: rows.map((r) => {
        const p = (r.payload ?? {}) as Record<string, unknown>;
        return {
          id: r.id,
          // 승인했지만 아직 실행 전(APPROVED)도 화면에는 승인으로 보인다
          status: r.status === 'APPROVED' ? 'EXECUTED' : r.status,
          title: r.title,
          reason: r.reason ?? undefined,
          payload: {
            kind: (p.kind as string) ?? r.kind.replace('office.', ''),
            date: (p.date as string) ?? '',
            item: (p.item as string) ?? '',
            amount: Number(p.amount ?? 0),
            days: Number(p.days ?? 0),
          },
        };
      }),
    };
  }

  async decide(
    u: AuthUser,
    id: string,
    d: { approved: boolean; reason?: string },
  ) {
    if (!(await this.people.exec(u)))
      throw new ForbiddenException(
        '직원 요청은 대표 · 총괄만 승인할 수 있어요.',
      );
    const a = await this.prisma.approval.findUnique({ where: { id } });
    if (!a || !REQUEST_KINDS.map(KIND_OF).includes(a.kind))
      throw new NotFoundException('요청을 찾지 못했어요.');
    if (d.approved) await this.approvals.approve(u, id);
    else await this.approvals.reject(u, id, d.reason?.trim() || undefined);
    return { ok: true };
  }

  async add(u: AuthUser, d: StaffRequestDto) {
    const conf = await this.people.requestConf();
    if (!conf.enabled)
      throw new BadRequestException('직원 승인 요청이 꺼져 있어요.');
    if (!conf.kinds.includes(d.kind))
      throw new BadRequestException(
        `${LABEL[d.kind]} 요청은 꺼져 있어요. 대표나 총괄이 팀 관리에서 켤 수 있어요.`,
      );
    if (d.kind === 'purchase' && !d.amount)
      throw new BadRequestException('금액을 적어 주세요.');
    const days = d.kind === 'leave' ? (d.days ?? 1) : 0;
    const payload = {
      kind: d.kind,
      date: d.date.slice(0, 10),
      item: d.item.trim(),
      amount: d.kind === 'purchase' ? d.amount! : 0,
      days,
    };
    const a = await this.approvals.request({
      kind: KIND_OF(d.kind),
      title: `${LABEL[d.kind]} 요청 · ${u.name}`,
      payload,
      requestedBy: u.id,
    });
    await this.audit.log({
      actor: u,
      action: 'office.request.create',
      target: 'Approval',
      targetId: a.id,
    });
    return { id: a.id };
  }
}
