import { createHash, pbkdf2Sync, randomBytes, randomInt } from 'node:crypto';
import {
  isRetiredShowcaseInvite, isRetiredShowcasePin, showcaseVerifier,
} from '../lib/retired-showcase-values.mjs';

export const showcaseCutoverMigration = '0025_retired_showcase_invites.sql';
const sourceGroup = 'course-demo-20261006';
const seededMembers = Array.from({ length: 5 }, (_, i) => `${sourceGroup}-member-${i}`);
const inviteAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const disabledPinHash = '!requires-reset';

function pinHash(pin, salt) {
  // The web handler uses the printable salt as UTF-8.
  return pbkdf2Sync(pin, salt, 100_000, 32, 'sha256').toString('hex');
}

async function rotatePublishedInvite(tx, matchesRetiredInvite) {
  const { rows } = await tx.execute({ sql: 'SELECT invite_code FROM groups WHERE id=?', args: [sourceGroup] });
  const previous = rows[0]?.invite_code;
  if (typeof previous !== 'string' || !matchesRetiredInvite(previous)) return;

  // Retain a previous replacement only if replaying the same backup repair.
  // The enclosing write transaction prevents another writer from taking it.
  const { rows: known } = await tx.execute({
    sql: 'SELECT replacement_code FROM retired_showcase_invites WHERE group_id=?', args: [sourceGroup],
  });
  let replacement = known[0]?.replacement_code;
  if (!replacement) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = Array.from({ length: 10 }, () => inviteAlphabet[randomInt(inviteAlphabet.length)]).join('');
      if (matchesRetiredInvite(candidate)) continue;
      const { rows: inUse } = await tx.execute({ sql: 'SELECT 1 FROM groups WHERE invite_code=?', args: [candidate] });
      if (!inUse.length) { replacement = candidate; break; }
    }
    if (!replacement) throw new Error('Could not allocate a unique showcase invite. Retry the migration.');
    await tx.execute({ sql: 'INSERT INTO retired_showcase_invites VALUES (?,?)', args: [sourceGroup, replacement] });
  }
  const changed = await tx.execute({
    sql: 'UPDATE groups SET invite_code=? WHERE id=? AND invite_code=?', args: [replacement, sourceGroup, previous],
  });
  if (changed.rowsAffected !== 1) throw new Error('Showcase invite changed during retirement. Retry the migration.');
}

export async function secureShowcaseAccess(tx, {
  adminPin = process.env.DEMO_ADMIN_PIN,
  retiredPin = process.env.RETIRED_SHOWCASE_PIN,
  retiredPinMatches = isRetiredShowcasePin,
  retiredInviteMatches = isRetiredShowcaseInvite,
} = {}) {
  // The migration and import both call this inside a write transaction.
  await rotatePublishedInvite(tx, retiredInviteMatches);
  if (retiredPin && !retiredPinMatches(sourceGroup, retiredPin)) {
    throw new Error('The optional retired showcase PIN did not match its public fingerprint.');
  }
  const validAdminPin = typeof adminPin === 'string' && /^\d{4,12}$/.test(adminPin)
    && !retiredPinMatches(sourceGroup, adminPin);
  const { rows } = await tx.execute({
    sql: `SELECT c.user_id, c.pin_salt, c.pin_hash, g.owner_id, m.kicked_at, m.blocked_at
      FROM member_credentials c JOIN groups g ON g.id=c.group_id
      JOIN members m ON m.group_id=c.group_id AND m.user_id=c.user_id
      WHERE c.group_id=? AND c.user_id IN (?,?,?,?,?)`,
    args: [sourceGroup, ...seededMembers],
  });
  const statements = [];
  const updatedRows = [];
  for (const row of rows) {
    // Version only old PBKDF2 verifiers. Earlier builds cannot match this new
    // storage format. Existing private PINs remain valid in the new build.
    if (!/^[a-f0-9]{64}$/.test(row.pin_hash)) continue;
    const member = [sourceGroup, row.user_id];
    const provenRetired = Boolean(retiredPin && pinHash(retiredPin, row.pin_salt) === row.pin_hash);
    const owner = row.user_id === row.owner_id && row.kicked_at === null && row.blocked_at === null;
    const recoverOwner = provenRetired && owner && validAdminPin;
    let salt = row.pin_salt;
    let verifier = showcaseVerifier(sourceGroup, row.user_id, row.pin_hash);
    if (provenRetired && !owner) {
      verifier = disabledPinHash;
    } else if (recoverOwner) {
      salt = randomBytes(16).toString('hex');
      verifier = showcaseVerifier(sourceGroup, row.user_id, pinHash(adminPin, salt));
    }

    updatedRows.push(statements.length);
    statements.push({
      sql: `UPDATE member_credentials SET pin_salt=?, pin_hash=?${recoverOwner ? ', failed_attempts=0, locked_until=NULL' : ''}
        WHERE group_id=? AND user_id=? AND pin_salt=? AND pin_hash=?
        AND EXISTS (SELECT 1 FROM groups WHERE id=? AND owner_id IS ?)`,
      args: [salt, verifier, ...member, row.pin_salt, row.pin_hash, sourceGroup, row.owner_id],
    });
    statements.push({ sql: 'DELETE FROM sessions WHERE group_id=? AND user_id=?', args: member });
    if (!retiredPin || provenRetired) {
      // Keeping the salt and a digest of the old verifier enables a future
      // exact check without copying a usable verifier or revoking any key.
      const verifierDigest = createHash('sha256').update(row.pin_hash).digest('hex');
      statements.push({
        sql: `INSERT INTO pending_showcase_watch_keys (token_hash, prior_pin_salt, prior_verifier_digest)
          SELECT token_hash, ?, ? FROM watch_links WHERE group_id=? AND user_id=?
          ON CONFLICT(token_hash) DO NOTHING`,
        args: [row.pin_salt, verifierDigest, ...member],
      });
    }
  }
  statements.push({
    sql: `DELETE FROM sessions WHERE group_id=? AND EXISTS (
      SELECT 1 FROM members m WHERE m.group_id=sessions.group_id AND m.user_id=sessions.user_id AND m.name LIKE '방문자-%'
      AND NOT EXISTS (SELECT 1 FROM member_credentials c WHERE c.group_id=m.group_id AND c.user_id=m.user_id)
    )`, args: [sourceGroup],
  });
  const results = await tx.batch(statements);
  if (updatedRows.some(i => results[i].rowsAffected !== 1)) {
    throw new Error('Showcase membership changed during credential retirement. Retry the migration.');
  }
}
