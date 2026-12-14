import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Job } from '@prisma/client';
import type { JobKind } from '@the-besir/shared';
import { PrismaService } from '../prisma/prisma.service';

export const LEASE_SECONDS = 300;

export interface EnqueueOptions {
  scope?: string;
  dedupeKey?: string;
  priority?: number;
  runAfter?: Date;
  maxAttempts?: number;
  routineRunId?: string;
  approvalId?: string;
}

/**
 * 작업 대기열. 작업은 리스로 빌려 가고, 리스가 끝나도 결과가 없으면(처리기가 죽었으면) 다시 대기열로 돌린다.
 * 여러 처리기가 동시에 가져가도 겹치지 않는다(FOR UPDATE SKIP LOCKED).
 */
@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** 같은 dedupeKey 작업이 이미 있으면 새로 만들지 않고 그 작업을 돌려준다 */
  async enqueue(
    kind: JobKind,
    params: Prisma.InputJsonValue,
    opts: EnqueueOptions = {},
  ): Promise<Job> {
    const data = { kind, params, ...opts };
    if (!opts.dedupeKey) return this.prisma.job.create({ data });
    return this.prisma.job.upsert({
      where: { dedupeKey: opts.dedupeKey },
      create: data,
      update: {},
    });
  }

  async lease(worker: string, kinds: string[]): Promise<Job | null> {
    if (kinds.length === 0) return null;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "Job"
      SET status = 'LEASED',
          worker = ${worker},
          "leaseUntil" = now() + make_interval(secs => ${LEASE_SECONDS}),
          attempts = attempts + 1,
          "startedAt" = COALESCE("startedAt", now())
      WHERE id = (
        SELECT id FROM "Job"
        WHERE status = 'QUEUED' AND "runAfter" <= now() AND kind = ANY(${kinds}::text[])
        ORDER BY priority, "createdAt"
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      RETURNING id`;
    if (rows.length === 0) return null;
    return this.prisma.job.findUnique({ where: { id: rows[0].id } });
  }

  async extend(worker: string, id: string) {
    await this.prisma.job.updateMany({
      where: { id, worker, status: { in: ['LEASED', 'RUNNING'] } },
      data: {
        status: 'RUNNING',
        leaseUntil: new Date(Date.now() + LEASE_SECONDS * 1000),
      },
    });
  }

  async complete(worker: string, id: string, result: Prisma.InputJsonValue) {
    await this.prisma.job.updateMany({
      where: { id, worker, status: { in: ['LEASED', 'RUNNING'] } },
      data: { status: 'DONE', result, error: null, finishedAt: new Date() },
    });
  }

  /** 재시도할 수 있으면 1분·4분·9분 뒤로 미뤄 다시 대기열에 넣는다 */
  async fail(
    worker: string,
    id: string,
    error: string,
    retryable: boolean,
    artifacts: string[] = [],
  ) {
    const job = await this.prisma.job.findFirst({
      where: { id, worker, status: { in: ['LEASED', 'RUNNING'] } },
    });
    if (!job) return;
    const retry = retryable && job.attempts < job.maxAttempts;
    await this.prisma.job.update({
      where: { id },
      data: retry
        ? {
            status: 'QUEUED',
            error,
            artifacts,
            worker: null,
            leaseUntil: null,
            runAfter: new Date(Date.now() + job.attempts ** 2 * 60_000),
          }
        : { status: 'FAILED', error, artifacts, finishedAt: new Date() },
    });
  }

  /** 작업이 끝날 때까지 기다린다. 결과를 바로 써야 하는 호출에 쓴다 */
  async waitFor(id: string, timeoutMs: number): Promise<Job> {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const job = await this.prisma.job.findUniqueOrThrow({ where: { id } });
      if (
        ['DONE', 'FAILED', 'CANCELED'].includes(job.status) ||
        Date.now() > until
      )
        return job;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  async requeueExpired() {
    try {
      const n = await this.prisma.$executeRaw`
        UPDATE "Job"
        SET status = CASE WHEN attempts >= "maxAttempts" THEN 'FAILED'::"JobStatus" ELSE 'QUEUED'::"JobStatus" END,
            error = COALESCE(error, '리스 만료: 처리기 응답 없음'),
            worker = CASE WHEN attempts >= "maxAttempts" THEN worker ELSE NULL END,
            "leaseUntil" = NULL,
            "finishedAt" = CASE WHEN attempts >= "maxAttempts" THEN now() ELSE NULL END
        WHERE status IN ('LEASED', 'RUNNING') AND "leaseUntil" < now()`;
      if (n > 0) this.logger.warn(`리스가 끝난 작업 ${n}건을 정리했다.`);
    } catch (e) {
      this.logger.error('리스 정리 실패', e as Error);
    }
  }
}
