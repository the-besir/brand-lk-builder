# Cloudtype 배포용. 빌드 컨텍스트는 레포 루트(brand-lk-builder)다.
#   docker build -f server/Dockerfile .
FROM node:22-slim
# ffmpeg: 인스타 · 스레드 사진 · 영상 압축과 인스타용 JPEG 변환 (src/interior/sns-media.ts)
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates ffmpeg && rm -rf /var/lib/apt/lists/*
RUN corepack enable
# 평면도 읽기 등 AI 가 부르는 구독 Claude Code. CLAUDE_CODE_OAUTH_TOKEN 이 있으면 쓴다 (src/ai/claude-cli.ts)
RUN npm install -g @anthropic-ai/claude-code && npm cache clean --force
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter "server..."
RUN pnpm turbo run build --filter=server
WORKDIR /repo/server
ENV NODE_ENV=production
EXPOSE 15080
# 실행할 때는 pnpm 을 거치지 않는다. corepack 이 시작할 때마다 pnpm 을 내려받아 기동이 30초 넘게 늦어진다.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node dist/main"]
