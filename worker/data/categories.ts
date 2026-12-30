// Rating categories and their scores. Every value is bound, and every write names the member.

/** `genreIds` is a JSON list, or null for all genres. */
export type Category = { id: string; name: string; genreIds: string | null; deletedAt: number | null };

/** A score of one viewing, in half-stars. */
export type Score = {
  entryId: string;
  categoryId: string;
  name: string;
  score: number;
  deletedAt: number | null;
};

/** All of them, the deleted ones too, in the order of their creation. */
export async function categoriesOf(db: D1Database, memberId: string) {
  const sql = `SELECT id, name, genre_ids AS genreIds, deleted_at AS deletedAt FROM categories
    WHERE member_id = ? ORDER BY created_at, rowid`;
  return (await db.prepare(sql).bind(memberId).all<Category>()).results;
}

export function findCategory(db: D1Database, id: string, memberId: string) {
  const sql = 'SELECT id FROM categories WHERE id = ? AND member_id = ? AND deleted_at IS NULL';
  return db.prepare(sql).bind(id, memberId).first();
}

export async function scoresOf(db: D1Database, memberId: string) {
  const sql = `SELECT s.entry_id AS entryId, c.id AS categoryId, c.name, s.score, c.deleted_at AS deletedAt
    FROM category_scores s JOIN categories c ON c.id = s.category_id
    WHERE c.member_id = ? ORDER BY c.created_at, c.rowid`;
  return (await db.prepare(sql).bind(memberId).all<Score>()).results;
}

type Fields = { name: string; key: string; genreIds: string | null };

export async function createCategory(db: D1Database, id: string, memberId: string, fields: Fields, now: number) {
  const sql = 'INSERT INTO categories (id, member_id, name, name_key, genre_ids, created_at) VALUES (?, ?, ?, ?, ?, ?)';
  await db.prepare(sql).bind(id, memberId, fields.name, fields.key, fields.genreIds, now).run();
}

/** All at once. A name the member already uses is skipped, even one taken just before. */
export async function createCategories(
  db: D1Database,
  memberId: string,
  list: (Fields & { id: string })[],
  now: number,
) {
  const sql = `INSERT INTO categories (id, member_id, name, name_key, genre_ids, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING`;
  await db.batch(list.map((one) => db.prepare(sql).bind(one.id, memberId, one.name, one.key, one.genreIds, now)));
}

export async function updateCategory(db: D1Database, id: string, memberId: string, fields: Fields) {
  const sql = 'UPDATE categories SET name = ?, name_key = ?, genre_ids = ? WHERE id = ? AND member_id = ?';
  await db.prepare(sql).bind(fields.name, fields.key, fields.genreIds, id, memberId).run();
}

export async function retireCategory(db: D1Database, id: string, memberId: string, now: number) {
  const sql = 'UPDATE categories SET deleted_at = ? WHERE id = ? AND member_id = ?';
  await db.prepare(sql).bind(now, id, memberId).run();
}

/** The statement that sets one score of a viewing, or removes it, to run with the viewing itself. */
export function writeScore(
  db: D1Database,
  entryId: string,
  memberId: string,
  categoryId: string,
  score: number | null,
) {
  if (score === null) {
    const sql = `DELETE FROM category_scores WHERE category_id = ?
      AND entry_id IN (SELECT id FROM diary_entries WHERE id = ? AND member_id = ?)`;
    return db.prepare(sql).bind(categoryId, entryId, memberId);
  }
  const sql = `INSERT INTO category_scores (entry_id, category_id, score)
    SELECT e.id, c.id, ? FROM diary_entries e JOIN categories c ON c.member_id = e.member_id
    WHERE e.id = ? AND e.member_id = ? AND c.id = ?
    ON CONFLICT (entry_id, category_id) DO UPDATE SET score = excluded.score`;
  return db.prepare(sql).bind(score, entryId, memberId, categoryId);
}
