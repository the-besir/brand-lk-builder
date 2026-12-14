import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  // 스키마는 영역별 파일로 나눠 prisma/schema 폴더에 둔다.
  schema: 'prisma/schema',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Supabase: 마이그레이션은 직접 연결(5432)을 쓴다. 앱은 DATABASE_URL(풀러)을 쓴다.
    url: process.env['DIRECT_URL'] ?? process.env['DATABASE_URL'],
    shadowDatabaseUrl: process.env['SHADOW_DATABASE_URL'],
  },
});
