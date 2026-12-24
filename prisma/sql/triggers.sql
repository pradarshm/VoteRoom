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
  -- Permit ONLY PostgreSQL ON DELETE SET NULL on pollId when an empty draft/archived poll
  -- is removed, while keeping every other audit field strictly immutable.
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
    -- Allow deleting candidates ONLY when removing an archived poll that has zero ballots.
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

-- Defense-in-depth trigger: lock votingMode permanently once a poll leaves DRAFT.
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
