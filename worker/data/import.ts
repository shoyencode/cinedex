// The writes of an import. One statement per table, whatever the number of rows: the free tier of D1 limits the
// queries of one request.
import type { TmdbFilm } from '../tmdb';

/** A viewing read from a file. `rating` is in half-stars; an empty review is none. */
export type Imported = { id: string; filmId: number; watchedOn: string | null; rating: number | null; review: string };

const sent = `SELECT value ->> 'id' AS id, value ->> 'filmId' AS film, value ->> 'watchedOn' AS day,
  value ->> 'rating' AS rating, value ->> 'review' AS review FROM json_each(?)`;

/** Adds the films or brings them up to date, in one statement. */
export function saveFilms(db: D1Database, films: TmdbFilm[], now: number) {
  return db
    .prepare(
      `INSERT INTO films (tmdb_id, title, original_title, release_date, poster_path, genre_ids, vote_count,
        vote_average, fetched_at)
      SELECT value ->> 'tmdbId', value ->> 'title', value ->> 'originalTitle', value ->> 'releaseDate',
        value ->> 'posterPath', value ->> 'genreIds', value ->> 'voteCount',
        value ->> 'voteAverage', ? FROM json_each(?) WHERE true
      ON CONFLICT (tmdb_id) DO UPDATE SET title = excluded.title, original_title = excluded.original_title,
        release_date = excluded.release_date, poster_path = excluded.poster_path, genre_ids = excluded.genre_ids,
        vote_count = excluded.vote_count, vote_average = excluded.vote_average, fetched_at = excluded.fetched_at`,
    )
    .bind(now, JSON.stringify(films));
}

/**
 * Adds the viewings that the diary of this member does not have, one per film and day, and fills a missing note or
 * review of those it has. A viewing without a date is only added for a film that the diary does not have at all, and
 * only fills one without a date. Nothing written is replaced. `viewings` holds each film and day once, and never a
 * film both with and without a date.
 */
export async function importViewings(
  db: D1Database,
  memberId: string,
  films: TmdbFilm[],
  viewings: Imported[],
  now: number,
) {
  const rows = JSON.stringify(viewings);
  await db.batch([
    saveFilms(db, films, now),
    db
      .prepare(
        `UPDATE diary_entries SET rating = s.rating FROM (${sent}) AS s WHERE diary_entries.member_id = ?
        AND diary_entries.film_id = s.film AND diary_entries.watched_on IS s.day
        AND diary_entries.rating IS NULL AND s.rating IS NOT NULL`,
      )
      .bind(rows, memberId),
    // No import_key: the import compares with the diary as it is, so a viewing deleted or moved comes back.
    db
      .prepare(
        `INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at)
        SELECT s.id, ?, s.film, s.day, s.rating, 'letterboxd', ? FROM (${sent}) AS s WHERE NOT EXISTS
          (SELECT 1 FROM diary_entries e WHERE e.member_id = ? AND e.film_id = s.film AND (s.day IS NULL OR e.watched_on = s.day))`,
      )
      .bind(memberId, now, rows, memberId),
    db
      .prepare(
        `INSERT INTO reviews (entry_id, body, updated_at) SELECT MIN(e.id), s.review, ? FROM (${sent}) AS s
        JOIN diary_entries e ON e.member_id = ? AND e.film_id = s.film AND e.watched_on IS s.day
        LEFT JOIN reviews r ON r.entry_id = e.id WHERE s.review <> ''
        GROUP BY s.id HAVING COUNT(r.entry_id) = 0`,
      )
      .bind(now, rows, memberId),
  ]);
}

/** The reviews that the diary of this member holds on these films. */
export async function reviewsOfFilms(db: D1Database, memberId: string, filmIds: number[]) {
  const sql = `SELECT e.film_id AS filmId, r.body FROM diary_entries e JOIN reviews r ON r.entry_id = e.id
    WHERE e.member_id = ? AND e.film_id IN (SELECT value FROM json_each(?))`;
  const query = db.prepare(sql).bind(memberId, JSON.stringify(filmIds));
  return (await query.all<{ filmId: number; body: string }>()).results;
}
