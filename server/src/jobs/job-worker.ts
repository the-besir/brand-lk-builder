import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { Job, Prisma } from '@prisma/client';
import type { JobKind } from '@the-besir/shared';
import { hostname } from 'node:os';
import { JobsService } from './jobs.service';

/** 작업 종류 하나를 처리한다. 돌려준 값이 결과로 남는다 */
export type JobHandler = (job: Job) => Promise<Prisma.InputJsonValue | void>;

/** 다시 해도 소용없는 실패(설정 누락, 동의 없음 등). 재시도하지 않는다 */
export class FatalJobError extends Error {}

/**
 * 작업 처리기. 등록된 종류의 작업을 대기열에서 가져와 처리한다.
 * - 기본: API 서버 안에서 같이 돈다 (JOB_WORKER 비움)
 * - JOB_WORKER=off: 이 프로세스에서는 처리하지 않는다 (별도 worker 서비스가 처리할 때 API 서버에 설정)
 * 동시 처리 수는 JOB_CONCURRENCY (기본 2).
 */
@Injectable()
export class JobWorker
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(JobWorker.name);
  private readonly handlers = new Map<string, JobHandler>();
  private readonly name = `${hostname()}:${process.pid}`;
  private stopped = false;
  private sweeper?: NodeJS.Timeout;

  constructor(private readonly jobs: JobsService) {}

  register(kind: JobKind, handler: JobHandler) {
    this.handlers.set(kind, handler);
  }

  onApplicationBootstrap() {
    if (process.env.JOB_WORKER === 'off') return;
    const n = Number(process.env.JOB_CONCURRENCY || 2);
    this.sweeper = setInterval(() => void this.jobs.requeueExpired(), 30_000);
    for (let i = 0; i < n; i++) void this.loop();
    this.logger.log(`작업 처리기 시작 (${this.name}, 동시 ${n}개)`);
  }

  onApplicationShutdown() {
    this.stopped = true;
    clearInterval(this.sweeper);
  }

  private async loop() {
    while (!this.stopped) {
      try {
        const did = await this.runOne();
        if (!did) await new Promise((r) => setTimeout(r, 3000));
      } catch (e) {
        this.logger.warn(`처리기 오류: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 10_000));
      }
    }
  }

  private async runOne(): Promise<boolean> {
    const job = await this.jobs.lease(this.name, [...this.handlers.keys()]);
    if (!job) return false;
    const keepAlive = setInterval(
      () => void this.jobs.extend(this.name, job.id).catch(() => undefined),
      60_000,
    );
    try {
      const result = await this.handlers.get(job.kind)!(job);
      await this.jobs.complete(this.name, job.id, result ?? {});
    } catch (e) {
      const err = e as Error;
      this.logger.error(`작업 실패 ${job.kind} ${job.id}: ${err.message}`);
      await this.jobs.fail(
        this.name,
        job.id,
        err.message,
        !(err instanceof FatalJobError),
      );
    } finally {
      clearInterval(keepAlive);
    }
    return true;
  }
}
