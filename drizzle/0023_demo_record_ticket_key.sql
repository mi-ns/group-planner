CREATE TABLE IF NOT EXISTS demo_record_ticket_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  key_hex TEXT NOT NULL CHECK (length(key_hex) = 64 AND key_hex NOT GLOB '*[^0-9a-f]*')
);
--> statement-breakpoint
INSERT INTO demo_record_ticket_key (id, key_hex)
VALUES (1, lower(hex(randomblob(32))))
ON CONFLICT(id) DO NOTHING;
