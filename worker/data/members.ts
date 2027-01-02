// What members see of each other: an id and a display name. A test account sees only itself, and nobody sees it.
export const visible = `(id = ?1 OR (test_until IS NULL AND EXISTS
  (SELECT 1 FROM members viewer WHERE viewer.id = ?1 AND viewer.test_until IS NULL)))`;
type Profile = { id: string; name: string };

export async function listMembers(db: D1Database, viewer: string) {
  const sql = `SELECT id, display_name AS name FROM members WHERE ${visible} ORDER BY display_name`;
  return (await db.prepare(sql).bind(viewer).all<Profile>()).results;
}

export function findMember(db: D1Database, id: string, viewer: string) {
  const sql = `SELECT id, display_name AS name FROM members WHERE id = ?2 AND ${visible}`;
  return db.prepare(sql).bind(viewer, id).first<Profile>();
}
