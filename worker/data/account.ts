// Everything about one member, for their export and their deletion. No hash of a token or of a code is read.
import { visible } from './members';
import {
  bothReviews,
  hasReview,
  heartsOf,
  readable,
  reviewDate,
  reviewText,
  reviewVisibility,
  type Visibility,
} from './reviews';

/** Times are in milliseconds since 1970, ratings in half-stars. */
export async function memberRows(db: D1Database, memberId: string) {
  const all = async <T>(sql: string, ...values: unknown[]) =>
    (
      await db
        .prepare(sql)
        .bind(...values)
        .all<T>()
    ).results;
  const [profile, passkeys, sessions, links, diary, categories, scores, watchlist, friends, kept] = await Promise.all([
    all<{ id: string; name: string; role: string; createdAt: number }>(
      'SELECT id, display_name AS name, role, created_at AS createdAt FROM members WHERE id = ?',
      memberId,
    ),
    all<{ id: string; publicKey: string; counter: number; transports: string; createdAt: number }>(
      `SELECT credential_id AS id, public_key AS publicKey, counter, transports, created_at AS createdAt
       FROM passkeys WHERE member_id = ? ORDER BY created_at, credential_id`,
      memberId,
    ),
    all<{ expiresAt: number }>(
      'SELECT expires_at AS expiresAt FROM sessions WHERE member_id = ? ORDER BY expires_at',
      memberId,
    ),
    all<{ kind: string; madeByYou: number; expiresAt: number; usedAt: number | null }>(
      `SELECT kind, created_by IS ? AS madeByYou, expires_at AS expiresAt, used_at AS usedAt
       FROM invitations WHERE member_id = ? OR created_by = ? ORDER BY expires_at`,
      memberId,
      memberId,
      memberId,
    ),
    all<{
      entryId: string;
      filmId: number;
      title: string | null;
      releaseDate: string | null;
      watchedOn: string | null;
      rating: number | null;
      handRating: number | null;
      source: string;
      createdAt: number;
      review: string | null;
      reviewVisibility: Visibility | null;
      reviewUpdatedAt: number | null;
      hearts: number | null;
    }>(
      `SELECT e.id AS entryId, f.tmdb_id AS filmId, f.title, f.release_date AS releaseDate, e.watched_on AS watchedOn, e.rating,
       e.hand_rating AS handRating, e.source, e.created_at AS createdAt, ${reviewText} AS review,
       ${reviewVisibility} AS reviewVisibility, ${reviewDate} AS reviewUpdatedAt,
       CASE WHEN ${hasReview} THEN ${heartsOf} END AS hearts
       FROM diary_entries e JOIN films f ON f.tmdb_id = e.film_id ${bothReviews}
       WHERE e.member_id = ? ORDER BY e.watched_on, e.created_at`,
      memberId,
    ),
    all<{ name: string; genreIds: string | null; createdAt: number; deletedAt: number | null }>(
      `SELECT name, genre_ids AS genreIds, created_at AS createdAt, deleted_at AS deletedAt
       FROM categories WHERE member_id = ? ORDER BY created_at, rowid`,
      memberId,
    ),
    all<{ entryId: string; category: string; score: number }>(
      `SELECT s.entry_id AS entryId, c.name AS category, s.score FROM category_scores s
       JOIN categories c ON c.id = s.category_id WHERE c.member_id = ? ORDER BY c.created_at, c.rowid`,
      memberId,
    ),
    all<{ filmId: number; title: string | null; releaseDate: string | null; addedAt: number }>(
      `SELECT f.tmdb_id AS filmId, f.title, f.release_date AS releaseDate, w.created_at AS addedAt
       FROM watchlist w JOIN films f ON f.tmdb_id = w.film_id WHERE w.member_id = ? ORDER BY w.created_at, w.rowid`,
      memberId,
    ),
    all<{ name: string; askedByYou: number; askedAt: number; acceptedAt: number | null }>(
      `SELECT m.display_name AS name, f.asked_by = ?1 AS askedByYou, f.created_at AS askedAt, f.accepted_at AS acceptedAt
       FROM friendships f JOIN members m ON m.id = CASE f.low_id WHEN ?1 THEN f.high_id ELSE f.low_id END
       WHERE f.low_id = ?1 OR f.high_id = ?1 ORDER BY f.created_at, m.display_name`,
      memberId,
    ),
    all<{ filmId: number }>(
      'SELECT film_id AS filmId FROM films_kept_for_friends WHERE member_id = ? ORDER BY film_id',
      memberId,
    ),
  ]);
  const filmsKeptForFriends = kept.map(({ filmId }) => filmId);
  // Only on reviews that the member may still read: a line must not say that a review closed to them is there.
  const heartsGiven = await all<{ filmId: number; title: string | null; givenOn: string }>(
    `SELECT f.tmdb_id AS filmId, f.title, date(h.created_at / 1000, 'unixepoch') AS givenOn
     FROM hearts h JOIN diary_entries e ON e.id = h.entry_id JOIN films f ON f.tmdb_id = e.film_id ${bothReviews}
     WHERE h.member_id = ?1 AND ${hasReview} AND ${readable}
     AND EXISTS (SELECT 1 FROM members WHERE id = e.member_id AND ${visible}) ORDER BY h.created_at, h.rowid`,
    memberId,
  );
  return {
    profile: profile[0],
    passkeys,
    sessions,
    links,
    diary,
    categories,
    scores,
    watchlist,
    friends,
    filmsKeptForFriends,
    heartsGiven,
  };
}

/**
 * Deletes a member; the database takes with them everything that names them (ON DELETE CASCADE). The owner stays
 * while anyone else is a member: checked in the same statement, so that nobody can join in between.
 */
export async function deleteMember(db: D1Database, memberId: string) {
  const sql = `DELETE FROM members WHERE id = ?
    AND (role != 'owner' OR NOT EXISTS (SELECT 1 FROM members WHERE id != ?)) RETURNING id`;
  return (await db.prepare(sql).bind(memberId, memberId).first()) !== null;
}
