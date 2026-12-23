import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { Approval, ApprovalStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

/** 승인된 일을 실제로 실행하는 함수. 종류(kind)마다 하나. 돌려준 값이 결과로 남는다 */
export type ApprovalHandler = (
  a: Approval,
) => Promise<Prisma.InputJsonValue | void>;

export interface ApprovalRequest {
  kind: string; // estimate.link, portal.invite, sns.post …
  title: string;
  payload: Prisma.InputJsonValue;
  refType?: string;
  refId?: string;
  requestedBy: string; // userId 또는 "routine:<key>" · "auto:<kind>"
  executeAt?: Date;
  /** 대표 알림을 따로 보내지 않는다 (여러 건을 한 번에 올리고 묶어 알릴 때) */
  quiet?: boolean;
}

/**
 * 승인함. 밖으로 나가는 행동(견적 링크 · 인스타 · 스레드 게시)은 여기 쌓였다가 승인 권한자가 승인하면 실행된다.
 * 실행기는 30초마다 승인됐고 실행 시각이 된 항목을 처리한다.
 */
@Injectable()
export class ApprovalsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ApprovalsService.name);
  private readonly handlers = new Map<string, ApprovalHandler>();
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.executeDue(), 30_000);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  registerHandler(kind: string, handler: ApprovalHandler) {
    this.handlers.set(kind, handler);
  }

  async request({ quiet, ...r }: ApprovalRequest) {
    const a = await this.prisma.approval.create({ data: r });
    if (!quiet)
      await this.notifications.notifyAdmins({
        kind: 'approval.request',
        title: `승인 요청: ${r.title}`,
        link: `/approvals?id=${a.id}`,
      });
    return a;
  }

  list(status?: ApprovalStatus) {
    return this.prisma.approval.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async get(id: string) {
    const a = await this.prisma.approval.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('승인 항목을 찾을 수 없어요.');
    return a;
  }

  /** 승인 전에 내용을 고친다(예: 견적 링크 안내 문구) */
  async edit(
    actor: AuthUser,
    id: string,
    d: {
      title?: string;
      payload?: Prisma.InputJsonValue;
      executeAt?: Date | null;
    },
  ) {
    const a = await this.get(id);
    if (a.status !== 'PENDING')
      throw new BadRequestException('대기 중인 항목만 고칠 수 있어요.');
    const updated = await this.prisma.approval.update({
      where: { id },
      data: d,
    });
    await this.audit.log({
      actor,
      action: 'approval.edit',
      target: 'Approval',
      targetId: id,
    });
    return updated;
  }

  async approve(actor: AuthUser, id: string) {
    const a = await this.decide(actor, id, 'APPROVED');
    if (!a.executeAt || a.executeAt <= new Date()) void this.executeDue();
    return a;
  }

  /** 여러 건 한 번에 승인 (이미 처리된 건은 건너뛴다) */
  async approveMany(actor: AuthUser, ids: string[]) {
    let ok = 0;
    const skipped: string[] = [];
    for (const id of [...new Set(ids)]) {
      try {
        await this.decide(actor, id, 'APPROVED');
        ok++;
      } catch {
        skipped.push(id);
      }
    }
    if (ok) void this.executeDue();
    return { approved: ok, skipped };
  }

  reject(actor: AuthUser, id: string, reason?: string) {
    return this.decide(actor, id, 'REJECTED', reason);
  }

  private async decide(
    actor: AuthUser,
    id: string,
    status: 'APPROVED' | 'REJECTED',
    reason?: string,
  ) {
    const res = await this.prisma.approval.updateMany({
      where: { id, status: 'PENDING' },
      data: { status, decidedBy: actor.id, decidedAt: new Date(), reason },
    });
    if (res.count === 0)
      throw new BadRequestException('이미 처리된 항목이에요.');
    await this.audit.log({
      actor,
      action: status === 'APPROVED' ? 'approval.approve' : 'approval.reject',
      target: 'Approval',
      targetId: id,
      diff: reason ? { reason } : undefined,
    });
    return this.get(id);
  }

  /** 승인됐고 실행 시각이 된 항목을 실행한다. 처리기가 아직 없는 종류는 그대로 둔다 */
  async executeDue() {
    if (this.running || this.handlers.size === 0) return;
    this.running = true;
    try {
      const due = await this.prisma.approval.findMany({
        where: {
          status: 'APPROVED',
          kind: { in: [...this.handlers.keys()] },
          OR: [{ executeAt: null }, { executeAt: { lte: new Date() } }],
        },
        take: 20,
      });
      for (const a of due) {
        try {
          const result = await this.handlers.get(a.kind)!(a);
          await this.prisma.approval.update({
            where: { id: a.id },
            data: {
              status: 'EXECUTED',
              result: result ?? undefined,
              error: null,
            },
          });
        } catch (e) {
          const msg = (e as Error).message;
          this.logger.error(`승인 항목 실행 실패 ${a.kind} ${a.id}: ${msg}`);
          await this.prisma.approval.update({
            where: { id: a.id },
            data: { status: 'FAILED', error: msg },
          });
          await this.notifications.notifyAdmins({
            kind: 'approval.failed',
            title: `실행 실패: ${a.title}`,
            body: msg.slice(0, 200),
            link: `/approvals?id=${a.id}`,
          });
        }
      }
    } finally {
      this.running = false;
    }
  }
}
