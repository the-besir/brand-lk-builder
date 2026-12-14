import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { assertEnv } from './common/env';

async function bootstrap() {
  assertEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Cloudtype·Vercel 프록시 뒤에서 실제 접속 IP 를 쓴다(감사로그·로그인 기록)
  app.set('trust proxy', true);
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  app.enableCors({
    origin: [process.env.ADMIN_URL, process.env.PORTAL_URL].filter(
      (o): o is string => !!o,
    ),
    credentials: true,
  });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT || 15080);
}
void bootstrap();
