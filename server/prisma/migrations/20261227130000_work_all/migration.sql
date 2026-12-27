-- 사무실 · 홈 · 팀 · 채팅 · 지출 · 견적계약 · 일정판 (1차 초벌)
-- CreateTable
CREATE TABLE "BoardTaskExtra" (
    "taskId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "vendorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "userIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startTime" TEXT,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "tentative" BOOLEAN NOT NULL DEFAULT false,
    "hideFromClient" BOOLEAN NOT NULL DEFAULT false,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardTaskExtra_pkey" PRIMARY KEY ("taskId")
);

-- CreateTable
CREATE TABLE "ProjectCheck" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "trade" TEXT,
    "startDate" DATE,
    "dueDate" DATE,
    "dueTime" TEXT,
    "dueTaskId" TEXT,
    "dueOffset" INTEGER,
    "dueBase" TEXT,
    "assigneeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tag" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'ALL',
    "important" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" TIMESTAMP(3),
    "doneBy" TEXT,
    "by" TEXT,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckTemplate" (
    "id" TEXT NOT NULL,
    "trade" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "setName" TEXT,
    "offset" INTEGER,
    "base" TEXT NOT NULL DEFAULT 'START',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatRoom" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "projectId" TEXT,
    "name" TEXT NOT NULL DEFAULT '',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "archivedBy" TEXT,
    "createdBy" TEXT,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMember" (
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joined" BOOLEAN NOT NULL DEFAULT true,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "muted" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "addedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatMember_pkey" PRIMARY KEY ("roomId","userId")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT,
    "text" TEXT NOT NULL DEFAULT '',
    "replyToId" TEXT,
    "mentions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "redactedAt" TIMESTAMP(3),
    "redactedBy" TEXT,
    "purgePending" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatAttachment" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "image" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DealProject" (
    "projectId" TEXT NOT NULL,
    "money" JSONB,
    "finishGroups" JSONB,
    "tradeSort" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "contract" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealProject_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "DealFinishExtra" (
    "finishId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "w" INTEGER,
    "d" INTEGER,
    "h" INTEGER,
    "photoId" TEXT,
    "ackAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealFinishExtra_pkey" PRIMARY KEY ("finishId")
);

-- CreateTable
CREATE TABLE "DealShareComment" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "logId" TEXT,
    "from" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "seen" BOOLEAN NOT NULL DEFAULT false,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealShareComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HomeNotice" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "startsOn" DATE,
    "endsOn" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HomeNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HomeNoticeDismiss" (
    "noticeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HomeNoticeDismiss_pkey" PRIMARY KEY ("noticeId","userId")
);

-- CreateTable
CREATE TABLE "HomeFeedback" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "by" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HomeFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HomeFeedbackLike" (
    "feedbackId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HomeFeedbackLike_pkey" PRIMARY KEY ("feedbackId","userId")
);

-- CreateTable
CREATE TABLE "HomeTaskAlarm" (
    "taskId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "alarm" TEXT NOT NULL,
    "by" TEXT,
    "sentAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HomeTaskAlarm_pkey" PRIMARY KEY ("taskId")
);

-- CreateTable
CREATE TABLE "HomeClientItem" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "model" TEXT,
    "size" TEXT,
    "url" TEXT,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "checkedBy" TEXT,
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HomeClientItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HomeWarehousePack" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "trade" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HomeWarehousePack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeEvent" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "endDate" DATE,
    "time" TEXT,
    "alarm" TEXT,
    "assigneeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allStaff" BOOLEAN NOT NULL DEFAULT false,
    "tag" TEXT,
    "leaveDays" DOUBLE PRECISION,
    "memo" TEXT,
    "projectId" TEXT,
    "place" TEXT,
    "repeat" TEXT,
    "repeatUntil" DATE,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "refType" TEXT,
    "refId" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfficeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeTodo" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "startDate" DATE,
    "dueDate" DATE,
    "dueTime" TEXT,
    "assigneeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tag" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'ALL',
    "important" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" TIMESTAMP(3),
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfficeTodo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeLeaveGrant" (
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "days" DOUBLE PRECISION NOT NULL,
    "memo" TEXT,
    "by" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfficeLeaveGrant_pkey" PRIMARY KEY ("userId","year")
);

-- CreateTable
CREATE TABLE "OfficeDriveFolder" (
    "id" TEXT NOT NULL,
    "parent" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfficeDriveFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeDriveAsset" (
    "id" TEXT NOT NULL,
    "folder" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "old" BOOLEAN NOT NULL DEFAULT false,
    "by" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfficeDriveAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpendEntry" (
    "id" TEXT NOT NULL,
    "office" BOOLEAN NOT NULL DEFAULT false,
    "date" DATE,
    "trade" TEXT,
    "vendorId" TEXT,
    "item" TEXT,
    "amount" INTEGER,
    "status" TEXT,
    "paidAt" DATE,
    "payDue" DATE,
    "method" TEXT,
    "memo" TEXT,
    "evidence" TEXT,
    "requestedBy" TEXT,
    "lines" JSONB,
    "kind" TEXT NOT NULL DEFAULT '자재',
    "usedOn" DATE,
    "payeeName" TEXT,
    "accountEnc" TEXT,
    "cardAlias" TEXT,
    "vatType" TEXT,
    "refund" BOOLEAN NOT NULL DEFAULT false,
    "points" INTEGER,
    "invoiceOn" BOOLEAN NOT NULL DEFAULT false,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "deduct" TEXT,
    "bear" BOOLEAN NOT NULL DEFAULT false,
    "tax" INTEGER,
    "net" INTEGER,
    "workers" JSONB,
    "splitGroup" TEXT,
    "splitLabel" TEXT,
    "recurringId" TEXT,
    "src" TEXT,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpendEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpendFile" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT '영수증',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpendFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpendRecurring" (
    "id" TEXT NOT NULL,
    "every" TEXT NOT NULL DEFAULT 'MONTHLY',
    "months" INTEGER NOT NULL DEFAULT 1,
    "day" INTEGER NOT NULL,
    "nextOn" DATE NOT NULL,
    "endOn" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "item" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT,
    "cardAlias" TEXT,
    "vendorId" TEXT,
    "payeeName" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpendRecurring_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpendIncome" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "cat" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT NOT NULL DEFAULT '계좌이체',
    "vat" TEXT NOT NULL DEFAULT '없음',
    "evidence" TEXT NOT NULL DEFAULT '발급안함',
    "issued" BOOLEAN NOT NULL DEFAULT false,
    "received" BOOLEAN NOT NULL DEFAULT true,
    "memo" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpendIncome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpendSettleNote" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "trade" TEXT NOT NULL,
    "plan" INTEGER,
    "text" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "by" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpendSettleNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffProfile" (
    "userId" TEXT NOT NULL,
    "jobRole" TEXT,
    "orgRole" TEXT NOT NULL DEFAULT 'MEMBER',
    "teamId" TEXT,
    "joinedOn" DATE,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "perms" JSONB,
    "leftAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "OrgTeam" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "colorKey" TEXT NOT NULL DEFAULT 'cobalt',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobRole" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "colorKey" TEXT NOT NULL DEFAULT 'cool',
    "system" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectTeam" (
    "projectId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectTeam_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "StaffInvite" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "jobRole" TEXT,
    "method" TEXT NOT NULL,
    "phoneEnc" TEXT,
    "tokenHash" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedUserId" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorExtra" (
    "vendorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PARTNER',
    "alias" TEXT NOT NULL DEFAULT '',
    "trades" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "payType" TEXT,
    "unitPrice" INTEGER,
    "unit" TEXT NOT NULL DEFAULT '일',
    "taxOnUs" BOOLEAN NOT NULL DEFAULT false,
    "payMethod" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "homepage" TEXT NOT NULL DEFAULT '',
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "linkOn" BOOLEAN NOT NULL DEFAULT false,
    "linkTokenHash" TEXT,
    "linkTokenEnc" TEXT,
    "linkOpens" INTEGER NOT NULL DEFAULT 0,
    "linkLastAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorExtra_pkey" PRIMARY KEY ("vendorId")
);

-- CreateTable
CREATE TABLE "VendorPerson" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneEnc" TEXT,
    "role" TEXT,
    "dayPay" INTEGER,
    "accountEnc" TEXT,
    "tax33" BOOLEAN NOT NULL DEFAULT false,
    "lead" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorPerson_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BoardTaskExtra_projectId_idx" ON "BoardTaskExtra"("projectId");

-- CreateIndex
CREATE INDEX "ProjectCheck_projectId_sort_idx" ON "ProjectCheck"("projectId", "sort");

-- CreateIndex
CREATE INDEX "ProjectCheck_dueTaskId_idx" ON "ProjectCheck"("dueTaskId");

-- CreateIndex
CREATE INDEX "ProjectCheck_doneAt_idx" ON "ProjectCheck"("doneAt");

-- CreateIndex
CREATE INDEX "CheckTemplate_trade_sort_idx" ON "CheckTemplate"("trade", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "ChatRoom_projectId_key" ON "ChatRoom"("projectId");

-- CreateIndex
CREATE INDEX "ChatRoom_kind_archived_idx" ON "ChatRoom"("kind", "archived");

-- CreateIndex
CREATE INDEX "ChatRoom_lastMessageAt_idx" ON "ChatRoom"("lastMessageAt");

-- CreateIndex
CREATE INDEX "ChatMember_userId_joined_idx" ON "ChatMember"("userId", "joined");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_seq_key" ON "ChatMessage"("seq");

-- CreateIndex
CREATE INDEX "ChatMessage_roomId_seq_idx" ON "ChatMessage"("roomId", "seq");

-- CreateIndex
CREATE INDEX "ChatMessage_roomId_updatedAt_idx" ON "ChatMessage"("roomId", "updatedAt");

-- CreateIndex
CREATE INDEX "ChatMessage_userId_idx" ON "ChatMessage"("userId");

-- CreateIndex
CREATE INDEX "ChatAttachment_roomId_image_createdAt_idx" ON "ChatAttachment"("roomId", "image", "createdAt");

-- CreateIndex
CREATE INDEX "ChatAttachment_messageId_idx" ON "ChatAttachment"("messageId");

-- CreateIndex
CREATE INDEX "ChatAttachment_fileId_idx" ON "ChatAttachment"("fileId");

-- CreateIndex
CREATE INDEX "DealFinishExtra_projectId_idx" ON "DealFinishExtra"("projectId");

-- CreateIndex
CREATE INDEX "DealShareComment_projectId_createdAt_idx" ON "DealShareComment"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "HomeNotice_active_createdAt_idx" ON "HomeNotice"("active", "createdAt");

-- CreateIndex
CREATE INDEX "HomeNoticeDismiss_userId_idx" ON "HomeNoticeDismiss"("userId");

-- CreateIndex
CREATE INDEX "HomeFeedback_createdAt_idx" ON "HomeFeedback"("createdAt");

-- CreateIndex
CREATE INDEX "HomeFeedback_by_idx" ON "HomeFeedback"("by");

-- CreateIndex
CREATE INDEX "HomeTaskAlarm_projectId_idx" ON "HomeTaskAlarm"("projectId");

-- CreateIndex
CREATE INDEX "HomeClientItem_projectId_createdAt_idx" ON "HomeClientItem"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "HomeClientItem_createdAt_idx" ON "HomeClientItem"("createdAt");

-- CreateIndex
CREATE INDEX "HomeWarehousePack_trade_sort_idx" ON "HomeWarehousePack"("trade", "sort");

-- CreateIndex
CREATE INDEX "OfficeEvent_date_idx" ON "OfficeEvent"("date");

-- CreateIndex
CREATE INDEX "OfficeEvent_repeat_repeatUntil_idx" ON "OfficeEvent"("repeat", "repeatUntil");

-- CreateIndex
CREATE INDEX "OfficeEvent_projectId_idx" ON "OfficeEvent"("projectId");

-- CreateIndex
CREATE INDEX "OfficeEvent_refType_refId_idx" ON "OfficeEvent"("refType", "refId");

-- CreateIndex
CREATE INDEX "OfficeTodo_doneAt_idx" ON "OfficeTodo"("doneAt");

-- CreateIndex
CREATE INDEX "OfficeTodo_dueDate_idx" ON "OfficeTodo"("dueDate");

-- CreateIndex
CREATE INDEX "OfficeDriveFolder_parent_sort_idx" ON "OfficeDriveFolder"("parent", "sort");

-- CreateIndex
CREATE INDEX "OfficeDriveAsset_folder_name_idx" ON "OfficeDriveAsset"("folder", "name");

-- CreateIndex
CREATE INDEX "OfficeDriveAsset_deletedAt_idx" ON "OfficeDriveAsset"("deletedAt");

-- CreateIndex
CREATE INDEX "SpendEntry_office_date_idx" ON "SpendEntry"("office", "date");

-- CreateIndex
CREATE INDEX "SpendEntry_splitGroup_idx" ON "SpendEntry"("splitGroup");

-- CreateIndex
CREATE INDEX "SpendEntry_recurringId_idx" ON "SpendEntry"("recurringId");

-- CreateIndex
CREATE INDEX "SpendEntry_cardAlias_idx" ON "SpendEntry"("cardAlias");

-- CreateIndex
CREATE UNIQUE INDEX "SpendFile_fileId_key" ON "SpendFile"("fileId");

-- CreateIndex
CREATE INDEX "SpendFile_entryId_idx" ON "SpendFile"("entryId");

-- CreateIndex
CREATE INDEX "SpendRecurring_active_nextOn_idx" ON "SpendRecurring"("active", "nextOn");

-- CreateIndex
CREATE INDEX "SpendIncome_date_idx" ON "SpendIncome"("date");

-- CreateIndex
CREATE INDEX "SpendSettleNote_trade_idx" ON "SpendSettleNote"("trade");

-- CreateIndex
CREATE UNIQUE INDEX "SpendSettleNote_projectId_trade_key" ON "SpendSettleNote"("projectId", "trade");

-- CreateIndex
CREATE INDEX "StaffProfile_teamId_idx" ON "StaffProfile"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "JobRole_label_key" ON "JobRole"("label");

-- CreateIndex
CREATE INDEX "ProjectTeam_teamId_idx" ON "ProjectTeam"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "StaffInvite_tokenHash_key" ON "StaffInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "StaffInvite_createdAt_idx" ON "StaffInvite"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "VendorExtra_linkTokenHash_key" ON "VendorExtra"("linkTokenHash");

-- CreateIndex
CREATE INDEX "VendorExtra_kind_idx" ON "VendorExtra"("kind");

-- CreateIndex
CREATE INDEX "VendorPerson_vendorId_sort_idx" ON "VendorPerson"("vendorId", "sort");

-- AddForeignKey
ALTER TABLE "ChatMember" ADD CONSTRAINT "ChatMember_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatAttachment" ADD CONSTRAINT "ChatAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

