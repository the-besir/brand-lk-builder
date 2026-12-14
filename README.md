# brand-lk-builder
엘케이빌더 인테리어 시공

더비서(the-besir)의 엘케이빌더 전용 레포. 명세는 https://the-besir.info/spec/lk-builder (요약 `docs/README.md`).

| 폴더 | 내용 | 로컬 포트 | 배포 |
|---|---|---|---|
| `server` | NestJS + Prisma API | 15080 | Cloudtype (`server/Dockerfile`, 빌드 컨텍스트는 레포 루트) |
| `admin` | 회사 콘솔 (Next.js) — 대표·직원·더비서 운영자 | 15001 | Vercel |
| `portal` | 고객 포털 (Next.js) — 지금은 준비 중 화면 | 15000 | Vercel |
| `packages/shared` | 공용 타입·상수 (메뉴, 작업 종류, AI 계약) | | |
| `packages/ui` | 콘솔 UI (CSS·아이콘·테마) | | |
| `packages/web` | admin·portal 공용 /api 중계(BFF)·로그인 사용자 | | |
| `ios`, `aos` | WebView 앱 (7단계) | | |

DB는 Supabase(Postgres)를 쓴다.

## 시작
```bash
nvm use            # Node 22
pnpm install
cp server/.env.example server/.env   # DATABASE_URL, JWT_SECRET 등 채우기
pnpm db:generate
pnpm db:migrate    # 마이그레이션 적용
pnpm --filter server user:create-admin   # 대표 계정 (비밀번호는 화면에 안 보이게 입력)
pnpm dev           # server + admin + portal (admin 은 API_URL 로 server 를 찾는다, 기본 localhost:15080)
```

운영자 계정은 `pnpm --filter server user:create-admin -- --operator` 로 만든다.
직원 계정과 메뉴 권한 · 원가 열람 · 승인 권한은 콘솔 설정 > 계정 · 권한에서 대표가 관리한다.

수집·입력 작업은 server 안의 작업 처리기가 처리한다(`server/src/jobs`). 브라우저 수집이 붙으면
같은 이미지로 Cloudtype 서비스를 하나 더 만들어 `node dist/worker` 로 실행하고, API 서버에는 `JOB_WORKER=off` 를 넣는다.
