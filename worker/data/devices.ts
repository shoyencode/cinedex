// Passkeys of a member, recovery links and the return of the owner. Every write names the member it touches.
import type { Passkey } from './accounts';

export async function listPasskeys(db: D1Database, memberId: string) {
  const sql = `SELECT credential_id AS id, created_at AS createdAt FROM passkeys
    WHERE member_id = ? ORDER BY created_at, credential_id`;
  return (await db.prepare(sql).bind(memberId).all<{ id: string; createdAt: number }>()).results;
}

/** Adds a passkey to a member, only if `condition` still holds at the time of writing. */
function insertPasskey(
  db: D1Database,
  memberId: string,
  key: Passkey,
  now: number,
  condition = 'true',
  ...values: unknown[]
) {
  const sql = `INSERT INTO passkeys (credential_id, member_id, public_key, counter, transports, created_at)
    SELECT ?, id, ?, ?, ?, ? FROM members WHERE id = ? AND ${condition}`;
  return db.prepare(sql).bind(key.credentialId, key.publicKey, key.counter, key.transports, now, memberId, ...values);
}

export async function addPasskey(db: D1Database, memberId: string, key: Passkey, now: number) {
  await insertPasskey(db, memberId, key, now).run();
}

/** Removes a passkey of this member, unless it is their last one. Their other sessions end with it. */
export async function removePasskey(db: D1Database, memberId: string, id: string, session: string) {
  const own = 'EXISTS (SELECT 1 FROM passkeys WHERE credential_id = ? AND member_id = ?)';
  const spare = '(SELECT COUNT(*) FROM passkeys WHERE member_id = ?) > 1';
  const results = await db.batch([
    db
      .prepare(`DELETE FROM sessions WHERE member_id = ? AND token_hash != ? AND ${own} AND ${spare}`)
      .bind(memberId, session, id, memberId, memberId),
    db
      .prepare(`DELETE FROM passkeys WHERE credential_id = ? AND member_id = ? AND ${spare}`)
      .bind(id, memberId, memberId),
  ]);
  return results[1]?.meta.changes === 1;
}

/**
 * Removes every passkey of this member but `keep`, and ends their other sessions, which a removed passkey may have
 * opened. `keep` has to be theirs: otherwise nothing is removed, and the answer is false.
 */
export async function removeOtherPasskeys(db: D1Database, memberId: string, keep: string, session: string) {
  const own = 'EXISTS (SELECT 1 FROM passkeys WHERE credential_id = ? AND member_id = ?)';
  const results = await db.batch([
    db
      .prepare(`DELETE FROM sessions WHERE member_id = ? AND token_hash != ? AND ${own}`)
      .bind(memberId, session, keep, memberId),
    db
      .prepare(`DELETE FROM passkeys WHERE member_id = ? AND credential_id != ? AND ${own}`)
      .bind(memberId, keep, keep, memberId),
    // Changes nothing: its count says whether `keep` is theirs, even when there was no other passkey to remove.
    db.prepare('UPDATE passkeys SET counter = counter WHERE credential_id = ? AND member_id = ?').bind(keep, memberId),
  ]);
  return results[2]?.meta.changes === 1;
}

/** A new link replaces the unused ones of the same member. False if this is not a member other than the owner. */
export async function createRecoveryLink(
  db: D1Database,
  hash: string,
  memberId: string,
  createdBy: string,
  expiresAt: number,
) {
  const results = await db.batch([
    db.prepare("DELETE FROM invitations WHERE kind = 'recover' AND member_id = ? AND used_at IS NULL").bind(memberId),
    db
      .prepare(
        `INSERT INTO invitations (token_hash, kind, member_id, created_by, expires_at)
         SELECT ?, 'recover', id, ?, ? FROM members WHERE id = ? AND role = 'member'`,
      )
      .bind(hash, createdBy, expiresAt, memberId),
  ]);
  return results[1]?.meta.changes === 1;
}

/** The member a recovery link is for, while it is unused and not expired. */
export function recoveryMember(db: D1Database, hash: string, now: number) {
  const sql = `SELECT m.id, m.display_name AS name FROM invitations i JOIN members m ON m.id = i.member_id
    WHERE i.token_hash = ? AND i.kind = 'recover' AND i.used_at IS NULL AND i.expires_at > ?`;
  return db.prepare(sql).bind(hash, now).first<{ id: string; name: string }>();
}

/** Adds the passkey, ends every session and uses up the link, in one transaction. False if the link is closed. */
export async function spendRecoveryLink(db: D1Database, memberId: string, key: Passkey, hash: string, now: number) {
  const open = `EXISTS (SELECT 1 FROM invitations WHERE token_hash = ? AND kind = 'recover' AND member_id = ?
    AND used_at IS NULL AND expires_at > ?)`;
  const results = await db.batch([
    insertPasskey(db, memberId, key, now, open, hash, memberId, now),
    db.prepare(`DELETE FROM sessions WHERE member_id = ? AND ${open}`).bind(memberId, hash, memberId, now),
    db
      .prepare('UPDATE invitations SET used_at = ? WHERE token_hash = ? AND member_id = ? AND used_at IS NULL')
      .bind(now, hash, memberId),
  ]);
  return results[0]?.meta.changes === 1;
}

export function findOwner(db: D1Database) {
  const sql = "SELECT id, display_name AS name FROM members WHERE role = 'owner'";
  return db.prepare(sql).first<{ id: string; name: string }>();
}

/** A new owner code: same effect as a recovery link, and the code is remembered, linked to no member. */
export async function recoverOwner(db: D1Database, ownerId: string, key: Passkey, codeHash: string, now: number) {
  const unused = 'NOT EXISTS (SELECT 1 FROM invitations WHERE token_hash = ?)';
  const results = await db.batch([
    insertPasskey(db, ownerId, key, now, unused, codeHash),
    db.prepare(`DELETE FROM sessions WHERE member_id = ? AND ${unused}`).bind(ownerId, codeHash),
    db
      .prepare(
        `INSERT INTO invitations (token_hash, kind, expires_at, used_at) SELECT ?, 'owner', ?, ? WHERE ${unused}`,
      )
      .bind(codeHash, now, now, codeHash),
  ]);
  return results[0]?.meta.changes === 1;
}
