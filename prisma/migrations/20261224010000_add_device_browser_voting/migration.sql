-- Additive migration: add DEVICE_BROWSER voting mode and privacy-safe device/burst metrics.
-- Preserves all existing polls, eligibility keys, invitations, ballots, receipts, and opinions.
-- Existing INVITATION polls map directly to the Verified UI with zero rekeying.

ALTER TYPE "VotingMode" ADD VALUE IF NOT EXISTS 'DEVICE_BROWSER';

ALTER TYPE "MetricEventType" ADD VALUE IF NOT EXISTS 'DUPLICATE_DEVICE';
ALTER TYPE "MetricEventType" ADD VALUE IF NOT EXISTS 'MISSING_DEVICE_CREDENTIAL';
ALTER TYPE "MetricEventType" ADD VALUE IF NOT EXISTS 'SUSPICIOUS_BURST';

-- Defense-in-depth trigger: lock votingMode permanently once a poll leaves DRAFT
-- (covers SCHEDULED, LIVE, PAUSED, CLOSED, and ARCHIVED).
CREATE OR REPLACE FUNCTION voteroom_lock_voting_mode()
RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' AND NEW."votingMode" IS DISTINCT FROM OLD."votingMode" THEN
    RAISE EXCEPTION 'Voting mode is locked after publication (current status: %). Duplicate as a new room to change modes.', OLD."status";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_poll_lock_voting_mode ON "Poll";
CREATE TRIGGER trg_poll_lock_voting_mode
  BEFORE UPDATE ON "Poll"
  FOR EACH ROW
  EXECUTE FUNCTION voteroom_lock_voting_mode();
