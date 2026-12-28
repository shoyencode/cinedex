// What members see of each other: an id and a display name.
type Profile = { id: string; name: string };

export async function listMembers(db: D1Database) {
  const sql = 'SELECT id, display_name AS name FROM members ORDER BY display_name';
  return (await db.prepare(sql).all<Profile>()).results;
}

export function findMember(db: D1Database, id: string) {
  return db.prepare('SELECT id, display_name AS name FROM members WHERE id = ?').bind(id).first<Profile>();
}
