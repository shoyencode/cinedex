// Who reads a review, and what the page of a film reads. Every value is bound, never written into the SQL.
import { friendIds } from './friends';
import { visible } from './members';

export type Visibility = 'friends' | 'members';

// A review is in `reviews`, for all members, or in `friend_reviews`, for its author and their friends. A viewing has a
// row in both only after an older version wrote on it: it then stays for friends, with the more recent text. Every
// query that reads a review joins both to `diary_entries e` and uses what follows.
export const bothReviews = `LEFT JOIN reviews r ON r.entry_id = e.id LEFT JOIN friend_reviews k ON k.entry_id = e.id`;
export const hasReview = '(r.entry_id IS NOT NULL OR k.entry_id IS NOT NULL)';
export const reviewText = 'CASE WHEN k.entry_id IS NULL OR r.updated_at > k.updated_at THEN r.body ELSE k.body END';
export const reviewDate =
  'CASE WHEN k.entry_id IS NULL OR r.updated_at > k.updated_at THEN r.updated_at ELSE k.updated_at END';
export const reviewVisibility = `CASE WHEN k.entry_id IS NOT NULL THEN 'friends' WHEN r.entry_id IS NOT NULL THEN 'members' END`;
/** Whether the member `?1` may read the review of the viewing `e`. */
export const readable = `(k.entry_id IS NULL OR e.member_id = ?1 OR e.member_id IN (${friendIds}))`;

/** How many hearts the review of the viewing `e` has. Only to show where that review is. */
export const heartsOf = '(SELECT COUNT(*) FROM hearts h WHERE h.entry_id = e.id)';
/** Whether the member `?1` gave one of them. */
export const heartedBy = 'EXISTS (SELECT 1 FROM hearts h WHERE h.entry_id = e.id AND h.member_id = ?1)';

/** `id` is that of the viewing, and `rating` is in half-stars. */
export type Review = { id: string; rating: number | null; text: string; hearts: number };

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
  const sql = `SELECT e.id, e.rating, ${reviewText} AS text, ${reviewVisibility} AS visibility,
      ${heartsOf} AS hearts
    FROM diary_entries e INDEXED BY diary_entries_film ${bothReviews}
    WHERE e.film_id = ? AND e.member_id = ? AND ${hasReview} ${latest}`;
  return (await db.prepare(sql).bind(filmId, memberId).all<Review & { visibility: Visibility }>()).results;
}

type Found = Review & { authorId: string; author: string; hearted: number };
const authors = `SELECT id, display_name AS name FROM members WHERE ${visible}`;
const signed = `e.id, e.rating, m.id AS authorId, m.name AS author, ${heartsOf} AS hearts, ${heartedBy} AS hearted`;

/**
 * The viewings of all the reviews of the friends of `viewer`, who come first on the page, the latest first. Read friend
 * by friend from the indexes alone: neither the ratings of the others nor the texts are opened. Sorted here: a sort by
 * the database reads every row a second time.
 */
export async function friendsReviewIds(db: D1Database, filmId: number, viewer: string) {
  const marked = (index: string, mark: string) =>
    `SELECT e.id, e.watched_on AS watchedOn, e.created_at AS createdAt FROM (${friendIds}) friend
    CROSS JOIN diary_entries e INDEXED BY ${index} ON e.film_id = ?2 AND e.member_id = friend.id
    WHERE e.${mark} = 1`;
  // UNION ALL: a plain UNION reads every row again to compare them. A viewing with both marks is dropped below.
  const sql = `${marked('diary_entries_friends', 'reviewed')}
    UNION ALL ${marked('diary_entries_kept', 'reviewed_for_friends')}`;
  type Seen = { id: string; watchedOn: string | null; createdAt: number };
  const { results } = await db.prepare(sql).bind(viewer, filmId).all<Seen>();
  // The order of `latest`: a viewing without a date is the oldest.
  const date = ({ watchedOn }: Seen) => watchedOn ?? '';
  results.sort((a, b) => (date(a) === date(b) ? b.createdAt - a.createdAt : date(a) < date(b) ? 1 : -1));
  return [...new Set(results.map(({ id }) => id))];
}

/** The reviews of these viewings that `viewer` may see, in the order given. */
export async function reviewsOfEntries(db: D1Database, viewer: string, ids: string[]) {
  const sql = `SELECT ${signed}, ${reviewText} AS text FROM json_each(?2) wanted
    CROSS JOIN diary_entries e ON e.id = wanted.value
    CROSS JOIN (${authors}) m ON m.id = e.member_id ${bothReviews}
    WHERE ${hasReview} AND ${readable} ORDER BY wanted.key`;
  return (await db.prepare(sql).bind(viewer, JSON.stringify(ids)).all<Found>()).results;
}

/**
 * Those of the other members that `viewer` may see, friends apart, `count` at most from the one at `from` on. Only
 * those for all members: a viewing that also has a row kept for friends is left out.
 */
export async function othersReviews(db: D1Database, filmId: number, viewer: string, from: number, count: number) {
  const sql = `SELECT ${signed}, r.body AS text
    FROM diary_entries e INDEXED BY diary_entries_reviewed
    CROSS JOIN (${authors}) m ON m.id = e.member_id
    CROSS JOIN reviews r ON r.entry_id = e.id
    WHERE e.film_id = ?2 AND e.reviewed = 1 AND e.member_id <> ?1
      AND e.member_id NOT IN (${friendIds})
      AND NOT EXISTS (SELECT 1 FROM friend_reviews k WHERE k.entry_id = e.id) ${latest} LIMIT ?3 OFFSET ?4`;
  return (await db.prepare(sql).bind(viewer, filmId, count, from).all<Found>()).results;
}

/** How many viewings of a film by this member earn its card: those with both a note and a review. */
export async function cardViewings(db: D1Database, filmId: number, memberId: string) {
  const sql = `SELECT COUNT(*) AS count FROM diary_entries e INDEXED BY diary_entries_film ${bothReviews}
    WHERE e.film_id = ? AND e.member_id = ? AND e.rating IS NOT NULL AND ${hasReview}`;
  return (await db.prepare(sql).bind(filmId, memberId).first<{ count: number }>())?.count ?? 0;
}
