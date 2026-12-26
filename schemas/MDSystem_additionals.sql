-- Run after the base MDSystem schema. Also safe on initialized databases.
-- One row per recipient. Store only a display summary and a reference,
-- never raw socket payloads, attachments, credentials or clinical notes.
BEGIN;

CREATE TABLE IF NOT EXISTS "NotificationHistory" (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "userId" integer NOT NULL REFERENCES "UserCredentials"(id) ON DELETE CASCADE,
  portal text NOT NULL CHECK (portal IN ('patient', 'staff')),
  branch "UserDesignation",
  "notificationId" text NOT NULL CHECK (length("notificationId") BETWEEN 1 AND 160),
  "eventType" text NOT NULL CHECK (length("eventType") BETWEEN 1 AND 128),
  title text NOT NULL,
  message text NOT NULL,
  "refId" text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  deleted_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '90 days'),
  CHECK ((portal = 'patient' AND branch IS NULL) OR (portal = 'staff' AND branch IS NOT NULL)),
  UNIQUE ("userId", portal, "notificationId")
);

-- Keep deleted IDs until expiry so retries cannot recreate a dismissed notice.
CREATE INDEX IF NOT EXISTS notification_history_inbox
  ON "NotificationHistory" ("userId", portal, branch, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS notification_history_expiry ON "NotificationHistory" (expires_at);

-- Callers must still scope by authenticated user, portal, branch and permissions.
CREATE OR REPLACE VIEW "ActiveNotificationHistory" AS
  SELECT id, "userId", portal, branch, "notificationId", "eventType", title,
         message, "refId", created_at, read_at, read_at IS NULL AS unread
  FROM "NotificationHistory"
  WHERE deleted_at IS NULL AND expires_at > now();

-- Bounded maintenance for a scheduled job. Expiry is immediate in the view.
CREATE OR REPLACE FUNCTION purge_expired_notifications() RETURNS bigint
LANGUAGE sql AS $$
  WITH expired AS (
    SELECT id FROM "NotificationHistory"
    WHERE expires_at <= now() ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
  ), removed AS (
    DELETE FROM "NotificationHistory" n USING expired WHERE n.id = expired.id RETURNING n.id
  )
  SELECT count(*) FROM removed;
$$;

COMMIT;
