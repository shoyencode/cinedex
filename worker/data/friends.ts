// Friends and friend requests. One row for each pair, the smaller id first; `?1` is the member who acts or looks.

/** The ids of the friends of `?1`. Only an accepted request counts: every rule about friends reads this. */
export const friendIds = `SELECT high_id AS id FROM friendships WHERE low_id = ?1 AND accepted_at IS NOT NULL
  UNION ALL SELECT low_id FROM friendships WHERE high_id = ?1 AND accepted_at IS NOT NULL`;

export async function areFriends(db: D1Database, memberId: string, otherId: string) {
  const sql = `SELECT 1 FROM (${friendIds}) WHERE id = ?2`;
  return (await db.prepare(sql).bind(memberId, otherId).first()) !== null;
}

const pair = 'low_id = min(?1, ?2) AND high_id = max(?1, ?2)';

/** Asks another member. If that one has already asked, the two become friends: one statement, whoever comes first. */
export async function askFriend(db: D1Database, memberId: string, otherId: string, now: number) {
  const sql = `INSERT INTO friendships (low_id, high_id, asked_by, created_at)
    VALUES (min(?1, ?2), max(?1, ?2), ?1, ?3)
    ON CONFLICT (low_id, high_id) DO UPDATE SET accepted_at = ?3 WHERE asked_by = ?2 AND accepted_at IS NULL`;
  await db.prepare(sql).bind(memberId, otherId, now).run();
}

/** Only the member who was asked accepts: the request must come from the other one. */
export async function acceptFriend(db: D1Database, memberId: string, otherId: string, now: number) {
  const sql = `UPDATE friendships SET accepted_at = ?3 WHERE ${pair} AND asked_by = ?2 AND accepted_at IS NULL`;
  await db.prepare(sql).bind(memberId, otherId, now).run();
}

/** Ends a friendship, withdraws a request or refuses one. The pair always holds `memberId`, so no one else's goes. */
export async function removeFriend(db: D1Database, memberId: string, otherId: string) {
  await db.prepare(`DELETE FROM friendships WHERE ${pair}`).bind(memberId, otherId).run();
}
