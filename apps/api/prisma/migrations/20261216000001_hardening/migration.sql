-- Database-level hardening that Prisma's schema language cannot express:
--  1. pg_trgm extension + GIN trigram index backing search.
--  2. Partial unique indexes enforcing one active access request per viewer,
--     one open report per reporter/profile, and one pending invite per account.
--  3. Append-only audit log: UPDATE, DELETE and TRUNCATE raise an exception.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX "profiles_search_text_trgm_idx" ON "profiles" USING GIN ("search_text" gin_trgm_ops);

CREATE UNIQUE INDEX "access_requests_one_active_per_viewer_idx"
  ON "access_requests" ("profile_id", "requester_id")
  WHERE "status" IN ('PENDING', 'APPROVED');

CREATE UNIQUE INDEX "reports_one_open_per_reporter_idx"
  ON "reports" ("profile_id", "reporter_id")
  WHERE "status" = 'OPEN' AND "reporter_id" IS NOT NULL;

CREATE UNIQUE INDEX "business_invites_one_pending_per_account_idx"
  ON "business_invites" ("business_profile_id", "invitee_id")
  WHERE "status" = 'PENDING';

CREATE OR REPLACE FUNCTION george_audit_logs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (attempted %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_logs_append_only_row ON "audit_logs";
CREATE TRIGGER audit_logs_append_only_row
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION george_audit_logs_append_only();

DROP TRIGGER IF EXISTS audit_logs_append_only_truncate ON "audit_logs";
CREATE TRIGGER audit_logs_append_only_truncate
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION george_audit_logs_append_only();
