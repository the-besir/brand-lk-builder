import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { assertEnv } from './common/env';

/**
 * 작업 처리 전용 프로세스. 브라우저 수집(Playwright)처럼 메모리를 많이 쓰는 작업이 생기면
 * 같은 이미지로 Cloudtype 서비스를 하나 더 띄워 `node dist/worker` 로 실행하고,
 * API 서버에는 JOB_WORKER=off 를 넣어 처리를 이쪽으로 넘긴다.
 */
async function bootstrap() {
  assertEnv();
  const app = await NestFactory.createApplicationContext(AppModule);
  app.enableShutdownHooks();
}
void bootstrap();
