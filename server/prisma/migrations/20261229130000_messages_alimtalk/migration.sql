-- 문자 · 알림톡 발송 기록을 다시 만든다 (2026-12-23 에 지운 Message 표 + 알림톡 칸)
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "projectId" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'sms',
    "templateId" TEXT,
    "pfId" TEXT,
    "vars" JSONB,
    "toName" TEXT NOT NULL,
    "toEnc" TEXT,
    "toMask" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "approvalId" TEXT,
    "providerId" TEXT,
    "sentAt" TIMESTAMP(3),
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Message_kind_refId_createdAt_idx" ON "Message"("kind", "refId", "createdAt");
CREATE INDEX "Message_createdAt_idx" ON "Message"("createdAt");
