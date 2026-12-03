CREATE TABLE retired_showcase_invites (
  group_id TEXT PRIMARY KEY NOT NULL,
  replacement_code TEXT NOT NULL
);
--> statement-breakpoint
-- A later approved retirement may only match a device key issued before the
-- targeted account was upgraded. No raw key or reusable PIN verifier is stored.
CREATE TABLE pending_showcase_watch_keys (
  token_hash TEXT PRIMARY KEY NOT NULL,
  prior_pin_salt TEXT NOT NULL,
  prior_verifier_digest TEXT NOT NULL
);
