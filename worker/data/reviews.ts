// What the page of a film reads: its ratings and its reviews. Every value is bound, never written into the SQL.
import { friendIds } from './friends';
import { visible } from './members';

/** `id` is that of the viewing, and `rating` is in half-stars. */
export type Review = { id: string; rating: number | null; text: string };

/**
 * How many members rated a film and the average of their own averages, kept by triggers of the database. `shared` is
 * false for a test account, which must not be shown them.
 */
export async function ratingsOf(db: D1Database, filmId: number, viewer: string) {
  const sql = `SELECT COALESCE(o.raters, 0) AS raters, o.average AS ratersAverage, m.test_until IS NULL AS shared
    FROM members m LEFT JOIN film_ratings o ON o.film_id = ?2 WHERE m.id = ?1`;
  const row = await db.prepare(sql).bind(viewer, filmId).first<{
    raters: number;
    ratersAverage: number | null;
    shared: number;
  }>();
  return row ?? { raters: 0, ratersAverage: null, shared: 0 };
}

// The latest seen first, then those without a date: an empty value is the smallest. `reviewed = 1` is written as in the
// index of the migration 0010, which is used only then.
const latest = 'ORDER BY e.watched_on DESC, e.created_at DESC';

/** The reviews of a film by this member: one for each viewing that has one. */
export async function ownReviews(db: D1Database, filmId: number, memberId: string) {
  const sql = `SELECT e.id, e.rating, r.body AS text FROM diary_entries e INDEXED BY diary_entries_film
    JOIN reviews r ON r.entry_id = e.id WHERE e.film_id = ? AND e.member_id = ? ${latest}`;
  return (await db.prepare(sql).bind(filmId, memberId).all<Review>()).results;
}

type Found = Review & { authorId: string; author: string };
const authors = `SELECT id, display_name AS name FROM members WHERE ${visible}`;
const signed = 'e.id, e.rating, r.body AS text, m.id AS authorId, m.name AS author';

/**
 * The viewings of all the reviews of the friends of `viewer`, who come first on the page, the latest first. Read friend
 * by friend from the index alone: neither the ratings of the others nor the texts are opened. Sorted here: a sort by
 * the database reads every row a second time.
 */
export async function friendsReviewIds(db: D1Database, filmId: number, viewer: string) {
  const sql = `SELECT e.id, e.watched_on AS watchedOn, e.created_at AS createdAt FROM (${friendIds}) friend
    CROSS JOIN diary_entries e INDEXED BY diary_entries_friends ON e.film_id = ?2 AND e.member_id = friend.id
    WHERE e.reviewed = 1`;
  type Seen = { id: string; watchedOn: string | null; createdAt: number };
  const { results } = await db.prepare(sql).bind(viewer, filmId).all<Seen>();
  // The order of `latest`: a viewing without a date is the oldest.
  const date = ({ watchedOn }: Seen) => watchedOn ?? '';
  results.sort((a, b) => (date(a) === date(b) ? b.createdAt - a.createdAt : date(a) < date(b) ? 1 : -1));
  return results.map(({ id }) => id);
}

/** The reviews of these viewings that `viewer` may see, in the order given. */
export async function reviewsOfEntries(db: D1Database, viewer: string, ids: string[]) {
  const sql = `SELECT ${signed} FROM json_each(?2) wanted
    CROSS JOIN diary_entries e ON e.id = wanted.value
    CROSS JOIN (${authors}) m ON m.id = e.member_id
    CROSS JOIN reviews r ON r.entry_id = e.id ORDER BY wanted.key`;
  return (await db.prepare(sql).bind(viewer, JSON.stringify(ids)).all<Found>()).results;
}

/** Those of the other members that `viewer` may see, friends apart, `count` at most from the one at `from` on. */
export async function othersReviews(db: D1Database, filmId: number, viewer: string, from: number, count: number) {
  const sql = `SELECT ${signed}
    FROM diary_entries e INDEXED BY diary_entries_reviewed
    CROSS JOIN (${authors}) m ON m.id = e.member_id
    CROSS JOIN reviews r ON r.entry_id = e.id
    WHERE e.film_id = ?2 AND e.reviewed = 1 AND e.member_id <> ?1
      AND e.member_id NOT IN (${friendIds}) ${latest} LIMIT ?3 OFFSET ?4`;
  return (await db.prepare(sql).bind(viewer, filmId, count, from).all<Found>()).results;
}

/** How many viewings of a film by this member earn its card: those with both a note and a review. */
export async function cardViewings(db: D1Database, filmId: number, memberId: string) {
  const sql = `SELECT COUNT(*) AS count FROM diary_entries e INDEXED BY diary_entries_film
    JOIN reviews r ON r.entry_id = e.id WHERE e.film_id = ? AND e.member_id = ? AND e.rating IS NOT NULL`;
  return (await db.prepare(sql).bind(filmId, memberId).first<{ count: number }>())?.count ?? 0;
}
