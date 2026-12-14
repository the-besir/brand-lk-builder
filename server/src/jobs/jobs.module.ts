import { Global, Module } from '@nestjs/common';
import { JobWorker } from './job-worker';
import { JobsService } from './jobs.service';

/** 작업 대기열과 처리기. 수집·입력 처리기는 각 기능 모듈이 JobWorker.register 로 붙인다 */
@Global()
@Module({
  providers: [JobsService, JobWorker],
  exports: [JobsService, JobWorker],
})
export class JobsModule {}
