-- CreateTable
CREATE TABLE "TeamChatGroup" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastMessageAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "TeamChatGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamChatGroupMember" (
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReadAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamChatGroupMember_pkey" PRIMARY KEY ("groupId","userId")
);

-- CreateTable
CREATE TABLE "TeamChatGroupMessage" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'text',
    "textEnc" TEXT NOT NULL,
    "attachmentUrl" TEXT,
    "attachmentName" TEXT,
    "attachmentType" TEXT,
    "attachmentSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamChatGroupMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TeamChatGroup_clinicId_archivedAt_idx" ON "TeamChatGroup"("clinicId", "archivedAt");

-- CreateIndex
CREATE INDEX "TeamChatGroupMember_userId_idx" ON "TeamChatGroupMember"("userId");

-- CreateIndex
CREATE INDEX "TeamChatGroupMessage_groupId_createdAt_idx" ON "TeamChatGroupMessage"("groupId", "createdAt");

-- AddForeignKey
ALTER TABLE "TeamChatGroup" ADD CONSTRAINT "TeamChatGroup_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamChatGroupMember" ADD CONSTRAINT "TeamChatGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "TeamChatGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamChatGroupMessage" ADD CONSTRAINT "TeamChatGroupMessage_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "TeamChatGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

