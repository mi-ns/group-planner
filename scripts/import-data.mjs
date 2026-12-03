// Import a SQLite export or { tables: { tableName: [row, ...] } } JSON backup.
// Run db:migrate first. The destination must contain no application rows.
import { createClient } from '@libsql/client';
import { readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { put } from '@vercel/blob';
import { secureShowcaseAccess } from './retire-showcase-access.mjs';
const input = process.argv[2];
const photoDirectory = process.argv[3];
if (!input) throw new Error('Usage: npm run db:import -- /path/backup.db [photo-directory] (or backup.json)');
if (!process.env.TURSO_DATABASE_URL) throw new Error('Set database credentials in .env.local.');
const tables = ['groups','members','member_credentials','goals','shared_goals','shared_participants','checkins','shared_checkins','group_notices','posts','post_reactions','post_comments','activity_media'];
const quote = name => `"${name.replaceAll('"', '""')}"`;
const target = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
let source;
try {
  for (const name of tables) {
    const count = await target.execute(`SELECT COUNT(*) AS n FROM ${quote(name)}`);
    if (Number(count.rows[0].n)) throw new Error('Destination is not empty. Use a new database to avoid overwriting records.');
  }
  let data;
  if (input.endsWith('.json')) data = JSON.parse(await readFile(input, 'utf8')).tables;
  else {
    source = createClient({ url: pathToFileURL(resolve(input)).href });
    data = {};
    for (const name of tables) data[name] = (await source.execute(`SELECT * FROM ${quote(name)}`)).rows;
  }
  if (!data || !tables.every(name => Array.isArray(data[name]))) throw new Error('Backup must include every documented application table.');
  const statements = [];
  for (const name of tables) {
    const columns = (await target.execute(`PRAGMA table_info(${quote(name)})`)).rows.map(row => String(row.name));
    for (const row of data[name]) {
      const names = Object.keys(row);
      if (!names.length || names.some(key => !columns.includes(key))) throw new Error(`Unexpected columns in ${name}`);
      statements.push({ sql: `INSERT INTO ${quote(name)} (${names.map(quote).join(',')}) VALUES (${names.map(() => '?').join(',')})`, args: names.map(key => row[key]) });
    }
  }
  // Photos are uploaded before the atomic import, so a upload failure leaves DB empty.
  const keys = [...new Set([...data.posts, ...data.activity_media].map(row => row.photo_key).filter(Boolean))];
  if (keys.length && !photoDirectory) throw new Error('Backup includes photos. Supply their directory with relative paths matching photo_key.');
  for (const key of keys) {
    const base = resolve(photoDirectory); const file = resolve(base, key);
    if (relative(base, file).startsWith('..')) throw new Error('Invalid photo path');
    const type = key.endsWith('.png') ? 'image/png' : /\.jpe?g$/.test(key) ? 'image/jpeg' : 'image/webp';
    await put(key, await readFile(file), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: type });
  }
  const tx = await target.transaction('write');
  try {
    if (statements.length) await tx.batch(statements);
    await secureShowcaseAccess(tx);
    await tx.commit();
  } finally {
    tx.close();
  }
  console.log(`Imported ${statements.length} rows and ${keys.length} photos. Members must sign in again; old sessions are not transferred.`);
} finally { source?.close(); target.close(); }
