-- AlterTable
ALTER TABLE "ClinicSettings" ADD COLUMN     "instagramCommentReplies" JSONB;

-- CreateTable
CREATE TABLE "InstagramCommentReply" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "commenterId" TEXT NOT NULL,
    "commenterUsername" TEXT,
    "matchedKeyword" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "dmSent" BOOLEAN NOT NULL DEFAULT false,
    "publicSent" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstagramCommentReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstagramCommentReply_commentId_key" ON "InstagramCommentReply"("commentId");

-- CreateIndex
CREATE INDEX "InstagramCommentReply_clinicId_createdAt_idx" ON "InstagramCommentReply"("clinicId", "createdAt");

-- CreateIndex
CREATE INDEX "InstagramCommentReply_clinicId_campaignId_idx" ON "InstagramCommentReply"("clinicId", "campaignId");
