import { createClient } from '@libsql/client';
import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
if (!process.env.TURSO_DATABASE_URL) throw new Error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env.local or Vercel.');
const db = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
try {
  await db.execute('CREATE TABLE IF NOT EXISTS _planner_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const files = (await readdir(new URL('../drizzle/', import.meta.url))).filter(name => /^\d+.*\.sql$/.test(name)).sort();
  for (const name of files) {
    const source = await readFile(new URL(`../drizzle/${name}`, import.meta.url), 'utf8');
    const checksum = createHash('sha256').update(source).digest('hex');
    const existing = await db.execute({ sql: 'SELECT checksum FROM _planner_migrations WHERE name = ?', args: [name] });
    if (existing.rows.length) {
      if (existing.rows[0].checksum !== checksum) throw new Error(`Previously applied migration changed: ${name}`);
      continue;
    }
    const statements = source.split('--> statement-breakpoint').map(sql => sql.trim()).filter(Boolean);
    await db.batch([...statements, { sql: 'INSERT INTO _planner_migrations VALUES (?, ?, ?)', args: [name, checksum, new Date().toISOString()] }], 'write');
    console.log(`Applied ${name}`);
  }
  console.log('Database ready.');
} finally { db.close(); }
