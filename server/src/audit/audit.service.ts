import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, UserKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  actor?: { id: string; kind: UserKind } | null;
  action: string; // "user.create", "approval.approve" …
  target?: string;
  targetId?: string;
  diff?: Prisma.InputJsonValue;
  ip?: string;
}

/** 누가 무엇을 바꿨는지 남긴다. 기록 실패가 본 작업을 막지 않게 한다. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(e: AuditEntry) {
    await this.prisma.auditLog
      .create({
        data: {
          userId: e.actor?.id,
          actorKind: e.actor?.kind,
          action: e.action,
          target: e.target,
          targetId: e.targetId,
          diff: e.diff,
          ip: e.ip,
        },
      })
      .catch((err: Error) =>
        this.logger.warn(`감사로그 기록 실패(${e.action}): ${err.message}`),
      );
  }
}
