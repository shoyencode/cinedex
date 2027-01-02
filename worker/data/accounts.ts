// Members, passkeys, sessions, challenges and invitations. Every value is bound, never written into the SQL.

export type Role = 'owner' | 'member';
export type Member = { id: string; name: string; role: Role };
export type Passkey = { credentialId: string; publicKey: string; counter: number; transports: string };

/** `memberId` names who the challenge adds a passkey to; null for new accounts. */
export async function saveChallenge(
  db: D1Database,
  hash: string,
  now: number,
  expiresAt: number,
  memberId: string | null,
) {
  await db.batch([
    db.prepare('DELETE FROM challenges WHERE expires_at <= ?').bind(now),
    db
      .prepare('INSERT INTO challenges (challenge_hash, member_id, expires_at) VALUES (?, ?, ?)')
      .bind(hash, memberId, expiresAt),
  ]);
}

/** A challenge answers once: it is deleted as it is read. */
export async function takeChallenge(db: D1Database, hash: string, now: number, memberId: string | null) {
  const sql = `DELETE FROM challenges WHERE challenge_hash = ? AND expires_at > ? AND member_id IS ?
    RETURNING challenge_hash`;
  return (await db.prepare(sql).bind(hash, now, memberId).first()) !== null;
}

export function findSignInKey(db: D1Database) {
  return db.prepare('SELECT key FROM sign_in_key').first<{ key: string }>();
}

/** Keeps the first key: of two requests at once, both then read the same one. */
export async function saveSignInKey(db: D1Database, key: string) {
  await db.prepare('INSERT INTO sign_in_key (id, key) VALUES (1, ?) ON CONFLICT DO NOTHING').bind(key).run();
}

/** False if this sign-in challenge was already used: of two requests at once, only one inserts it. */
export async function spendChallenge(db: D1Database, hash: string, expiresAt: number, clearBefore: number) {
  const results = await db.batch([
    db.prepare('DELETE FROM used_challenges WHERE expires_at <= ?').bind(clearBefore),
    db
      .prepare('INSERT INTO used_challenges (challenge_hash, expires_at) VALUES (?, ?) ON CONFLICT DO NOTHING')
      .bind(hash, expiresAt),
  ]);
  return results[1]?.meta.changes === 1;
}

// A test invitation has no `expires_at` that counts: a version of this code that does not know `test_until` refuses it.
const open = "kind = 'join' AND used_at IS NULL AND COALESCE(test_until, expires_at) > ?";

/** The open invitation of this link, or null. `testUntil` is only there for a test account. */
export function openInvitation(db: D1Database, hash: string, now: number) {
  const sql = `SELECT test_until AS testUntil FROM invitations WHERE token_hash = ? AND ${open}`;
  return db.prepare(sql).bind(hash, now).first<{ testUntil: number | null }>();
}

export async function createInvitation(db: D1Database, hash: string, createdBy: string, expiresAt: number) {
  const sql = "INSERT INTO invitations (token_hash, kind, created_by, expires_at) VALUES (?, 'join', ?, ?)";
  await db.prepare(sql).bind(hash, createdBy, expiresAt).run();
}

export async function codeWasUsed(db: D1Database, hash: string) {
  return (await db.prepare('SELECT 1 FROM invitations WHERE token_hash = ?').bind(hash).first()) !== null;
}

export async function nameIsTaken(db: D1Database, name: string) {
  return (await db.prepare('SELECT 1 FROM members WHERE display_name = ?').bind(name).first()) !== null;
}

/** Inserts the member, only if `condition` still holds at the time of writing. */
function insertMember(db: D1Database, member: Member, now: number, condition: string, ...values: unknown[]) {
  const sql = `INSERT INTO members (id, display_name, role, created_at) SELECT ?, ?, ?, ? WHERE ${condition}`;
  return db.prepare(sql).bind(member.id, member.name, member.role, now, ...values);
}

function insertPasskey(db: D1Database, memberId: string, passkey: Passkey, now: number) {
  const sql = `INSERT INTO passkeys (credential_id, member_id, public_key, counter, transports, created_at)
    SELECT ?, id, ?, ?, ?, ? FROM members WHERE id = ?`;
  const { credentialId, publicKey, counter, transports } = passkey;
  return db.prepare(sql).bind(credentialId, publicKey, counter, transports, now, memberId);
}

// A batch is one transaction, and D1 runs one write at a time: when two people send the same link at once,
// the second batch finds it used and writes nothing. A failure (name already taken) leaves the link unused.

/** Creates the member and uses up their invitation. False if the link is no longer open. */
export async function joinWithInvitation(db: D1Database, member: Member, passkey: Passkey, hash: string, now: number) {
  const usable = `EXISTS (SELECT 1 FROM invitations WHERE token_hash = ? AND ${open})`;
  const results = await db.batch([
    insertMember(db, member, now, usable, hash, now),
    insertPasskey(db, member.id, passkey, now),
    db
      .prepare(
        `UPDATE invitations SET used_at = ?, member_id = ? WHERE token_hash = ? AND used_at IS NULL
         AND EXISTS (SELECT 1 FROM members WHERE id = ?)`,
      )
      .bind(now, member.id, hash, member.id),
    db
      .prepare('UPDATE members SET test_until = (SELECT test_until FROM invitations WHERE token_hash = ?) WHERE id = ?')
      .bind(hash, member.id),
  ]);
  return results[0]?.meta.changes === 1;
}

/** Creates the owner and remembers the code, so it never works again. False if there is already an owner. */
export async function createOwner(db: D1Database, member: Member, passkey: Passkey, codeHash: string, now: number) {
  const free = `NOT EXISTS (SELECT 1 FROM members WHERE role = 'owner')
    AND NOT EXISTS (SELECT 1 FROM invitations WHERE token_hash = ?)`;
  const results = await db.batch([
    insertMember(db, member, now, free, codeHash),
    insertPasskey(db, member.id, passkey, now),
    db
      .prepare(
        `INSERT INTO invitations (token_hash, kind, expires_at, used_at)
         SELECT ?, 'owner', ?, ? FROM members WHERE id = ?`,
      )
      .bind(codeHash, now, now, member.id),
  ]);
  return results[0]?.meta.changes === 1;
}

/** Mode "dev" only: its invitations are not in the database and work any number of times. */
export async function createMember(db: D1Database, member: Member, passkey: Passkey, now: number) {
  await db.batch([insertMember(db, member, now, 'true'), insertPasskey(db, member.id, passkey, now)]);
}

export function findPasskey(db: D1Database, credentialId: string) {
  const sql = `SELECT credential_id AS credentialId, public_key AS publicKey, counter, transports,
    member_id AS memberId FROM passkeys WHERE credential_id = ?`;
  return db.prepare(sql).bind(credentialId).first<Passkey & { memberId: string }>();
}

export async function saveCounter(db: D1Database, credentialId: string, counter: number) {
  await db.prepare('UPDATE passkeys SET counter = ? WHERE credential_id = ?').bind(counter, credentialId).run();
}

export async function createSession(db: D1Database, hash: string, memberId: string, now: number, expiresAt: number) {
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    db
      .prepare('INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, ?)')
      .bind(hash, memberId, expiresAt),
  ]);
}

export function findSession(db: D1Database, hash: string, now: number) {
  const sql = `SELECT m.id, m.display_name AS name, m.role, s.expires_at AS expiresAt
    FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ? AND s.expires_at > ?
    AND (m.test_until IS NULL OR m.test_until > ?)`;
  return db.prepare(sql).bind(hash, now, now).first<Member & { expiresAt: number }>();
}

export async function renewSession(db: D1Database, hash: string, expiresAt: number) {
  await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(expiresAt, hash).run();
}

/** The test accounts whose time is over go, with all they wrote, and so do their invitations. */
export async function deleteOldTests(db: D1Database, now: number) {
  await db.batch([
    db.prepare('DELETE FROM members WHERE test_until <= ?').bind(now),
    db.prepare('DELETE FROM invitations WHERE test_until <= ?').bind(now),
  ]);
}

export async function deleteSession(db: D1Database, hash: string) {
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
}
