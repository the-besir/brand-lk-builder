# brand-lk-builder
엘케이빌더 인테리어 시공

더비서(the-besir)의 엘케이빌더 전용 레포. 명세는 https://the-besir.info/spec/lk-builder (요약 `docs/README.md`).

| 폴더 | 내용 | 로컬 포트 | 배포 |
|---|---|---|---|
| `server` | NestJS + Prisma API | 15080 | Cloudtype (`server/Dockerfile`, 빌드 컨텍스트는 레포 루트) |
| `admin` | 회사 콘솔 (Next.js) — 대표·직원·더비서 운영자 | 15001 | Vercel |
| `landing` | 회사 홈페이지(`/`, `public/index.html` · `public/img`) + 고객 페이지 `/p` · 견적 `/e` · 문의 폼 `/inquiry` (Next.js) | 15000 | Vercel `lk-builder-landing` |
| `packages/shared` | 공용 타입·상수 (메뉴, 작업 종류, AI 계약) | | |
| `packages/ui` | 콘솔 UI (CSS·아이콘·테마) | | |
| `packages/web` | admin·landing 공용 /api 중계(BFF)·로그인 사용자 | | |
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
pnpm dev           # server + admin + landing (admin 은 API_URL 로 server 를 찾는다, 기본 localhost:15080)
```

서버가 처음 뜰 때 `ADMIN_INITIAL_EMAIL` · `ADMIN_INITIAL_PASSWORD` 가 있으면 그 이메일로 대표(ADMIN) 계정을 만든다. 첫 로그인 뒤 콘솔에서 비밀번호를 바꾼다.

운영자 계정은 `pnpm --filter server user:create-admin -- --operator` 로 만든다.
직원 계정과 메뉴 권한 · 원가 열람 · 승인 권한은 콘솔 설정 > 계정 · 권한에서 대표가 관리한다.

수집·입력 작업은 server 안의 작업 처리기가 처리한다(`server/src/jobs`). 브라우저 수집이 붙으면
같은 이미지로 Cloudtype 서비스를 하나 더 만들어 `node dist/worker` 로 실행하고, API 서버에는 `JOB_WORKER=off` 를 넣는다.

## 배포
- server: `main` 에 서버 관련 변경이 push 되면 `.github/workflows/deploy-server.yml` 이 Cloudtype(`the-besir/lk-builder`, stage `main`)에 배포한다.
  GitHub 시크릿 `CLOUDTYPE_TOKEN`, `CLOUDTYPE_APP_YAML`(= Cloudtype 콘솔 서비스 CLI 탭 yaml 원문)이 필요하다. 콘솔에서 환경변수를 바꾸면 yaml 을 시크릿에 다시 붙여 넣는다.
- admin · landing: Vercel 프로젝트(`lk-builder-admin` · `lk-builder-landing`)의 Root Directory 는 `admin` · `landing`,, 환경변수 `API_URL` 에 Cloudtype server 주소를 넣는다.
