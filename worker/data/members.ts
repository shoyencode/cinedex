// What members see of each other: an id and a display name. A test account sees only itself, and nobody sees it.
export const visible = `(id = ?1 OR (test_until IS NULL AND EXISTS
  (SELECT 1 FROM members viewer WHERE viewer.id = ?1 AND viewer.test_until IS NULL)))`;
type Profile = { id: string; name: string };
/** What a member is to the one who looks. Nothing for oneself, and for a member with no request either way. */
export type FriendState = 'friend' | 'sent' | 'received';

export async function listMembers(db: D1Database, viewer: string) {
  // One look-up by the primary key for each member: no row of another pair is read.
  const sql = `SELECT id, display_name AS name, CASE WHEN f.accepted_at IS NOT NULL THEN 'friend'
    WHEN f.asked_by = ?1 THEN 'sent' WHEN f.asked_by IS NOT NULL THEN 'received' END AS state
    FROM members LEFT JOIN friendships f ON f.low_id = min(id, ?1) AND f.high_id = max(id, ?1)
    WHERE ${visible} ORDER BY display_name`;
  const { results } = await db.prepare(sql).bind(viewer).all<Profile & { state: FriendState | null }>();
  return results.map(({ state, ...member }) => (state ? { ...member, state } : member));
}

export function findMember(db: D1Database, id: string, viewer: string) {
  const sql = `SELECT id, display_name AS name FROM members WHERE id = ?2 AND ${visible}`;
  return db.prepare(sql).bind(viewer, id).first<Profile>();
}
