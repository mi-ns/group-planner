CREATE INDEX demo_copies_by_age ON groups(created_at, id)
WHERE id GLOB 'demo-copy-*' AND length(id) = 42 AND substr(id, 11) NOT GLOB '*[^0-9a-f]*' AND invite_code = 'copy:' || id;
--> statement-breakpoint
-- Admission is atomic with the snapshot. An existing visit can still use its copy when full.
CREATE TRIGGER limit_public_demo_copies BEFORE INSERT ON groups
WHEN NEW.id GLOB 'demo-copy-*' AND length(NEW.id) = 42 AND substr(NEW.id, 11) NOT GLOB '*[^0-9a-f]*' AND NEW.invite_code = 'copy:' || NEW.id
BEGIN
  SELECT RAISE(ABORT, 'Public demo copy capacity reached') WHERE EXISTS (
    SELECT 1 FROM groups
    WHERE id GLOB 'demo-copy-*' AND length(id) = 42 AND substr(id, 11) NOT GLOB '*[^0-9a-f]*' AND invite_code = 'copy:' || id
    LIMIT 1 OFFSET 999
  );
END;
--> statement-breakpoint
CREATE TABLE demo_copy_photo_deletions (
  photo_key TEXT PRIMARY KEY NOT NULL,
  group_id TEXT NOT NULL,
  retry_after TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX demo_copy_photos_due ON demo_copy_photo_deletions(retry_after, photo_key);
