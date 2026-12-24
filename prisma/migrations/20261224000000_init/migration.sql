-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('OWNER', 'ADMIN', 'MODERATOR');

-- CreateEnum
CREATE TYPE "PollStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'LIVE', 'PAUSED', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "VotingMode" AS ENUM ('STRICT_IP', 'INVITATION');

-- CreateEnum
CREATE TYPE "ResultVisibility" AS ENUM ('LIVE', 'AFTER_VOTING', 'AFTER_CLOSE');

-- CreateEnum
CREATE TYPE "ActivityMode" AS ENUM ('LIVE_20', 'DELAYED_GROUPED', 'OFF');

-- CreateEnum
CREATE TYPE "OpinionMode" AS ENUM ('DISABLED', 'ADMIN_ONLY', 'MODERATED_PUBLIC');

-- CreateEnum
CREATE TYPE "OpinionModerationState" AS ENUM ('PENDING', 'APPROVED', 'HIDDEN', 'REMOVED');

-- CreateEnum
CREATE TYPE "MetricEventType" AS ENUM ('DUPLICATE_IP', 'DUPLICATE_INVITATION', 'INVALID_INVITATION', 'RATE_LIMITED', 'VERIFICATION_FAILED', 'VERIFICATION_OUTAGE', 'CLOSED_POLL_ATTEMPT');

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'OWNER',
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "mfaSecretEncrypted" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminRecoveryCode" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminRecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminSession" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "mfaVerified" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "userAgentSummary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Poll" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleHi" TEXT,
    "description" TEXT,
    "descriptionHi" TEXT,
    "rules" TEXT,
    "rulesHi" TEXT,
    "bannerKey" TEXT,
    "status" "PollStatus" NOT NULL DEFAULT 'DRAFT',
    "votingMode" "VotingMode" NOT NULL DEFAULT 'STRICT_IP',
    "resultVisibility" "ResultVisibility" NOT NULL DEFAULT 'LIVE',
    "activityMode" "ActivityMode" NOT NULL DEFAULT 'LIVE_20',
    "opinionMode" "OpinionMode" NOT NULL DEFAULT 'ADMIN_ONLY',
    "shuffleCandidates" BOOLEAN NOT NULL DEFAULT false,
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "eligibilitySecretVersion" INTEGER NOT NULL DEFAULT 1,
    "retentionDeleteAfter" TIMESTAMP(3),
    "eligibilityCleanedAt" TIMESTAMP(3),
    "contactEmail" TEXT,
    "privacyNotice" TEXT,
    "privacyNoticeHi" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Poll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Candidate" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameHi" TEXT,
    "bio" TEXT,
    "bioHi" TEXT,
    "photoKey" TEXT,
    "photoFocalX" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "photoFocalY" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ballot" (
    "id" TEXT NOT NULL,
    "displayKey" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "coarseBucket" TIMESTAMP(3) NOT NULL,
    "hourBucket" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ballot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EligibilityClaim" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "eligibilityKey" TEXT NOT NULL,
    "secretVersion" INTEGER NOT NULL,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EligibilityClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvitationCode" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "codeDigest" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "label" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "redeemedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvitationCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubmissionReceipt" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "sessionKeyHash" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "receiptTokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACCEPTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubmissionReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Opinion" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "publicConsent" BOOLEAN NOT NULL DEFAULT false,
    "moderationState" "OpinionModerationState" NOT NULL DEFAULT 'PENDING',
    "timeBucket" TIMESTAMP(3) NOT NULL,
    "moderatedById" TEXT,
    "moderatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Opinion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PollMetricEvent" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "eventType" "MetricEventType" NOT NULL,
    "hourBucket" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PollMetricEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAuditLog" (
    "id" TEXT NOT NULL,
    "adminId" TEXT,
    "action" TEXT NOT NULL,
    "pollId" TEXT,
    "reason" TEXT,
    "changesJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE INDEX "AdminRecoveryCode_adminId_idx" ON "AdminRecoveryCode"("adminId");

-- CreateIndex
CREATE UNIQUE INDEX "AdminSession_tokenHash_key" ON "AdminSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AdminSession_adminId_idx" ON "AdminSession"("adminId");

-- CreateIndex
CREATE INDEX "AdminSession_expiresAt_idx" ON "AdminSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Poll_slug_key" ON "Poll"("slug");

-- CreateIndex
CREATE INDEX "Poll_status_isFeatured_idx" ON "Poll"("status", "isFeatured");

-- CreateIndex
CREATE INDEX "Poll_startsAt_endsAt_idx" ON "Poll"("startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "Candidate_pollId_sortOrder_idx" ON "Candidate"("pollId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_pollId_id_key" ON "Candidate"("pollId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Ballot_displayKey_key" ON "Ballot"("displayKey");

-- CreateIndex
CREATE INDEX "Ballot_pollId_acceptedAt_idx" ON "Ballot"("pollId", "acceptedAt" DESC);

-- CreateIndex
CREATE INDEX "Ballot_pollId_candidateId_idx" ON "Ballot"("pollId", "candidateId");

-- CreateIndex
CREATE INDEX "Ballot_pollId_hourBucket_idx" ON "Ballot"("pollId", "hourBucket");

-- CreateIndex
CREATE INDEX "EligibilityClaim_pollId_claimedAt_idx" ON "EligibilityClaim"("pollId", "claimedAt");

-- CreateIndex
CREATE UNIQUE INDEX "EligibilityClaim_pollId_eligibilityKey_key" ON "EligibilityClaim"("pollId", "eligibilityKey");

-- CreateIndex
CREATE INDEX "InvitationCode_pollId_batchId_idx" ON "InvitationCode"("pollId", "batchId");

-- CreateIndex
CREATE INDEX "InvitationCode_pollId_redeemedAt_idx" ON "InvitationCode"("pollId", "redeemedAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvitationCode_pollId_codeDigest_key" ON "InvitationCode"("pollId", "codeDigest");

-- CreateIndex
CREATE UNIQUE INDEX "SubmissionReceipt_receiptTokenHash_key" ON "SubmissionReceipt"("receiptTokenHash");

-- CreateIndex
CREATE INDEX "SubmissionReceipt_pollId_sessionKeyHash_idx" ON "SubmissionReceipt"("pollId", "sessionKeyHash");

-- CreateIndex
CREATE UNIQUE INDEX "SubmissionReceipt_pollId_idempotencyKey_key" ON "SubmissionReceipt"("pollId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Opinion_pollId_moderationState_createdAt_idx" ON "Opinion"("pollId", "moderationState", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "PollMetricEvent_pollId_hourBucket_idx" ON "PollMetricEvent"("pollId", "hourBucket");

-- CreateIndex
CREATE UNIQUE INDEX "PollMetricEvent_pollId_eventType_hourBucket_key" ON "PollMetricEvent"("pollId", "eventType", "hourBucket");

-- CreateIndex
CREATE INDEX "AdminAuditLog_pollId_createdAt_idx" ON "AdminAuditLog"("pollId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt" DESC);

-- AddForeignKey
ALTER TABLE "AdminRecoveryCode" ADD CONSTRAINT "AdminRecoveryCode_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminSession" ADD CONSTRAINT "AdminSession_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Candidate" ADD CONSTRAINT "Candidate_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ballot" ADD CONSTRAINT "Ballot_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ballot" ADD CONSTRAINT "Ballot_pollId_candidateId_fkey" FOREIGN KEY ("pollId", "candidateId") REFERENCES "Candidate"("pollId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EligibilityClaim" ADD CONSTRAINT "EligibilityClaim_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitationCode" ADD CONSTRAINT "InvitationCode_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionReceipt" ADD CONSTRAINT "SubmissionReceipt_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opinion" ADD CONSTRAINT "Opinion_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opinion" ADD CONSTRAINT "Opinion_moderatedById_fkey" FOREIGN KEY ("moderatedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollMetricEvent" ADD CONSTRAINT "PollMetricEvent_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAuditLog" ADD CONSTRAINT "AdminAuditLog_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAuditLog" ADD CONSTRAINT "AdminAuditLog_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- VoteRoom PostgreSQL Immutability & Integrity Triggers
-- Limits note: A PostgreSQL database superuser/owner can disable triggers or alter schema.
-- These triggers enforce append-only integrity for normal application roles and prevent
-- accidental ballot mutation, ballot deletion, or audit-log tampering.

CREATE OR REPLACE FUNCTION voteroom_prevent_ballot_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Ballot records are immutable and cannot be updated or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ballot_no_update_delete ON "Ballot";
CREATE TRIGGER trg_ballot_no_update_delete
  BEFORE UPDATE OR DELETE ON "Ballot"
  FOR EACH ROW
  EXECUTE FUNCTION voteroom_prevent_ballot_mutation();

CREATE OR REPLACE FUNCTION voteroom_prevent_audit_mutation()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD."pollId" IS NOT NULL
     AND NEW."pollId" IS NULL
     AND NEW."id" = OLD."id"
     AND NEW."adminId" IS NOT DISTINCT FROM OLD."adminId"
     AND NEW."action" = OLD."action"
     AND NEW."reason" IS NOT DISTINCT FROM OLD."reason"
     AND NEW."changesJson" IS NOT DISTINCT FROM OLD."changesJson"
     AND NEW."createdAt" = OLD."createdAt" THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'AdminAuditLog is append-only and cannot be updated or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_no_update_delete ON "AdminAuditLog";
CREATE TRIGGER trg_audit_no_update_delete
  BEFORE UPDATE OR DELETE ON "AdminAuditLog"
  FOR EACH ROW
  EXECUTE FUNCTION voteroom_prevent_audit_mutation();

-- Prevent mutating Candidate identities on published polls (DRAFT only).
CREATE OR REPLACE FUNCTION voteroom_freeze_published_candidates()
RETURNS trigger AS $$
DECLARE
  v_status text;
  v_poll_id text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_poll_id := OLD."pollId";
  ELSE
    v_poll_id := NEW."pollId";
  END IF;

  SELECT "status"::text INTO v_status FROM "Poll" WHERE "id" = v_poll_id;
  IF v_status IS NOT NULL AND v_status <> 'DRAFT' THEN
    IF TG_OP = 'DELETE' AND v_status = 'ARCHIVED' AND NOT EXISTS (
      SELECT 1 FROM "Ballot" WHERE "pollId" = v_poll_id
    ) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Candidates cannot be modified after a poll is published (current status: %).', v_status;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_candidate_freeze_published ON "Candidate";
CREATE TRIGGER trg_candidate_freeze_published
  BEFORE INSERT OR UPDATE OR DELETE ON "Candidate"
  FOR EACH ROW
  EXECUTE FUNCTION voteroom_freeze_published_candidates();

-- Site-wide admin settings table (e.g. toggling public visibility of demo polls)
CREATE TABLE IF NOT EXISTS "SiteSetting" (
  "key" TEXT NOT NULL,
  "valueJson" JSONB NOT NULL,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteSetting_pkey" PRIMARY KEY ("key")
);
