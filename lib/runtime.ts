import { createClient, type Client, type InValue, type ResultSet } from "@libsql/client";
import { put, get, del, list } from "@vercel/blob";
import { DEMO_SOURCE_GROUP } from "./demo-copy-ids";
import { postVisibility } from "./post-visibility";

let client: Client | undefined;
export function databaseClient(): Client {
  if (!client) {
    const url = process.env.TURSO_DATABASE_URL;
    if (!url) throw new Error("TURSO_DATABASE_URL is required. See README.md.");
    if (process.env.VERCEL && url.startsWith("file:")) throw new Error("Vercel requires a remote Turso database.");
    client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  }
  return client;
}
function result(value: ResultSet) {
  return { results: value.rows, meta: { changes: value.rowsAffected }, success: true };
}
export class D1PreparedStatement {
  constructor(readonly sql: string, readonly args: InValue[] = []) {}
  bind(...args: InValue[]) { return new D1PreparedStatement(this.sql, args); }
  async first<T = Record<string, unknown>>() {
    const value = await databaseClient().execute({ sql: this.sql, args: this.args });
    return (value.rows[0] as unknown as T) ?? null;
  }
  async all<T = Record<string, unknown>>() {
    const value = await databaseClient().execute({ sql: this.sql, args: this.args });
    return { ...result(value), results: value.rows as unknown as T[] };
  }
  async run() { return result(await databaseClient().execute({ sql: this.sql, args: this.args })); }
}
const DB = {
  prepare: (sql: string) => new D1PreparedStatement(sql),
  async batch(statements: D1PreparedStatement[]) {
    if (!statements.length) return [];
    return (await databaseClient().batch(statements.map(({ sql, args }) => ({ sql, args })), "write")).map(result);
  },
};

const inheritedPrefix = "demo-source:";

// An inherited photo is a read-only reference. If the owner hides or deletes
// its source, even a visitor with an older copy should stop seeing the image.
async function visibleSourcePhoto(alias: string): Promise<string | null> {
  const key = alias.slice(inheritedPrefix.length);
  const sourceDirectory = DEMO_SOURCE_GROUP + "/";
  if (!key.startsWith(sourceDirectory) ||
      !/^(?:posts\/)?[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/.test(key.slice(sourceDirectory.length))) return null;

  const visible = await DB.prepare(`
    SELECT 1 FROM posts p JOIN members m ON m.group_id=p.group_id AND m.user_id=p.user_id
      WHERE p.group_id=? AND p.photo_key=? AND m.kicked_at IS NULL AND m.blocked_at IS NULL AND ${postVisibility}
    UNION ALL
    SELECT 1 FROM shared_goals g JOIN activity_media a ON a.goal_id=g.id AND a.scope='shared'
      JOIN shared_checkins c ON c.goal_id=a.goal_id AND c.user_id=a.user_id AND c.date=a.date
      JOIN members m ON m.group_id=g.group_id AND m.user_id=a.user_id
      WHERE g.group_id=? AND a.photo_key=? AND g.deleted_at IS NULL AND m.kicked_at IS NULL AND m.blocked_at IS NULL
    UNION ALL
    SELECT 1 FROM goals g JOIN activity_media a ON a.goal_id=g.id AND a.scope='personal' AND a.user_id=g.user_id
      JOIN checkins c ON c.goal_id=a.goal_id AND c.date=a.date
      JOIN members m ON m.group_id=g.group_id AND m.user_id=g.user_id
      WHERE g.group_id=? AND a.photo_key=? AND g.deleted_at IS NULL AND g.visibility='group'
        AND m.kicked_at IS NULL AND m.blocked_at IS NULL
    LIMIT 1`).bind(DEMO_SOURCE_GROUP, key, DEMO_SOURCE_GROUP, key, DEMO_SOURCE_GROUP, key).first();
  return visible ? key : null;
}

// Keep stable database keys while storing photos in a private Blob store.
async function blobUrl(key: string) {
  const page = await list({ prefix: key, limit: 10 });
  return page.blobs.find(blob => blob.pathname === key)?.url ?? null;
}
const BUCKET = {
  async put(key: string, bytes: Uint8Array<ArrayBuffer>, options: { httpMetadata: { contentType: string } }) {
    if (key.startsWith(inheritedPrefix)) throw new Error("Inherited demo photos are read-only");
    return put(key, Buffer.from(bytes), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: options.httpMetadata.contentType });
  },
  async get(key: string) {
    const resolved = key.startsWith(inheritedPrefix) ? await visibleSourcePhoto(key) : key;
    if (!resolved) return null;
    const url = await blobUrl(resolved);
    if (!url) return null;
    const photo = await get(url, { access: "private" });
    if (!photo || photo.statusCode !== 200) return null;
    return { body: photo.stream, httpMetadata: { contentType: photo.blob.contentType } };
  },
  async delete(key: string) {
    if (key.startsWith(inheritedPrefix)) return;
    const url = await blobUrl(key);
    if (url) await del(url);
  },
};
export const env = { DB, BUCKET };
