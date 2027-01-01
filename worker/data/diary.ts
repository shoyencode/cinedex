// Films, diary entries and reviews. Every value is bound, never written into the SQL.
import type { TmdbFilm } from '../tmdb';

/** `handRating` keeps the note set by hand while category scores replace it in `rating`. */
export type Viewing = { watchedOn: string; rating: number | null; handRating: number | null; review: string };

/** A viewing with its film and review. `rating` is in half-stars. */
export type Entry = {
  id: string;
  memberId: string;
  tmdbId: number;
  title: string | null;
  releaseDate: string | null;
  posterPath: string | null;
  fetchedAt: number;
  genreIds: string | null;
  watchedOn: string | null;
  rating: number | null;
  handRating: number | null;
  review: string | null;
};

const select = `SELECT e.id, e.member_id AS memberId, f.tmdb_id AS tmdbId, f.title, f.release_date AS releaseDate,
    f.poster_path AS posterPath, f.fetched_at AS fetchedAt, f.genre_ids AS genreIds, e.watched_on AS watchedOn, e.rating,
    e.hand_rating AS handRating, r.body AS review
  FROM diary_entries e JOIN films f ON f.tmdb_id = e.film_id LEFT JOIN reviews r ON r.entry_id = e.id`;

/** The latest viewing first; those without a date last. */
export async function entriesOf(db: D1Database, memberId: string) {
  const sql = `${select} WHERE e.member_id = ? ORDER BY e.watched_on DESC NULLS LAST, e.created_at DESC`;
  return (await db.prepare(sql).bind(memberId).all<Entry>()).results;
}

export function findEntry(db: D1Database, id: string) {
  return db.prepare(`${select} WHERE e.id = ?`).bind(id).first<Entry>();
}

export function findFilm(db: D1Database, tmdbId: number) {
  const sql = `SELECT tmdb_id AS tmdbId, title, release_date AS releaseDate, poster_path AS posterPath,
    fetched_at AS fetchedAt, genre_ids AS genreIds FROM films WHERE tmdb_id = ?`;
  return db.prepare(sql).bind(tmdbId).first<{
    tmdbId: number;
    title: string | null;
    releaseDate: string | null;
    posterPath: string | null;
    fetchedAt: number;
    genreIds: string | null;
  }>();
}

/** Adds the film or brings it up to date. An upsert, never a replacement: the entries keep their film. */
export async function saveFilm(db: D1Database, film: TmdbFilm, now: number) {
  const sql = `INSERT INTO films (tmdb_id, title, original_title, release_date, poster_path, genre_ids,
    vote_count, vote_average, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (tmdb_id) DO UPDATE SET title = excluded.title,
    original_title = excluded.original_title, release_date = excluded.release_date,
    poster_path = excluded.poster_path, genre_ids = excluded.genre_ids,
    vote_count = excluded.vote_count, vote_average = excluded.vote_average, fetched_at = excluded.fetched_at`;
  const { tmdbId, title, originalTitle, releaseDate, posterPath, genreIds, voteCount, voteAverage } = film;
  await db
    .prepare(sql)
    .bind(tmdbId, title, originalTitle, releaseDate, posterPath, JSON.stringify(genreIds), voteCount, voteAverage, now)
    .run();
}

/** Removes what came from TMDB from the films fetched before `limit`. The rows stay: diaries point to them. */
export async function clearFilms(db: D1Database, limit: number) {
  const sql = `UPDATE films SET title = NULL, original_title = NULL, release_date = NULL, poster_path = NULL,
    genre_ids = NULL, vote_count = NULL, vote_average = NULL WHERE fetched_at < ? AND title IS NOT NULL`;
  await db.prepare(sql).bind(limit).run();
}

/** A film that TMDB no longer has: its data goes, and it is asked for again only when it is old again. */
export async function forgetFilm(db: D1Database, tmdbId: number, now: number) {
  const sql = `UPDATE films SET title = NULL, original_title = NULL, release_date = NULL, poster_path = NULL,
    genre_ids = NULL, vote_count = NULL, vote_average = NULL, fetched_at = ? WHERE tmdb_id = ?`;
  await db.prepare(sql).bind(now, tmdbId).run();
}

/** The films fetched before `limit`, oldest first. */
export async function staleFilms(db: D1Database, limit: number, count: number) {
  const sql = 'SELECT tmdb_id AS tmdbId FROM films WHERE fetched_at < ? ORDER BY fetched_at LIMIT ?';
  return (await db.prepare(sql).bind(limit, count).all<{ tmdbId: number }>()).results.map((film) => film.tmdbId);
}

/** The films to fetch again: those fetched before `limit`, and those saved without their votes or average. */
export async function filmsToRenew(db: D1Database, limit: number, count: number) {
  const sql = `SELECT tmdb_id AS tmdbId FROM films WHERE fetched_at < ?
    OR (title IS NOT NULL AND (vote_count IS NULL OR vote_average IS NULL))
    ORDER BY fetched_at LIMIT ?`;
  return (await db.prepare(sql).bind(limit, count).all<{ tmdbId: number }>()).results.map((film) => film.tmdbId);
}

/** A film with a card, and what decides its rarity. */
export type ReviewedFilm = {
  tmdbId: number;
  title: string | null;
  releaseDate: string | null;
  posterPath: string | null;
  voteCount: number | null;
  voteAverage: number | null;
  raters: number;
  ratersAverage: number | null;
};

/**
 * The films with a viewing of this member that has both a note and a review, the latest seen first. `raters` is how
 * many members rated each film, and `ratersAverage` the average of their own averages: one voice each, out of 10 as
 * ratings are in half-stars. A test account, which nobody sees, does not count.
 */
export async function reviewedFilms(db: D1Database, memberId: string) {
  const sql = `WITH mine AS (
      SELECT e.film_id, MAX(e.watched_on) AS seen, MAX(e.created_at) AS added
      FROM diary_entries e JOIN reviews r ON r.entry_id = e.id
      WHERE e.member_id = ? AND e.rating IS NOT NULL GROUP BY e.film_id
    ), voices AS (
      SELECT film_id, AVG(rating) AS average FROM diary_entries
      WHERE rating IS NOT NULL AND film_id IN (SELECT film_id FROM mine)
        AND member_id NOT IN (SELECT id FROM members WHERE test_until IS NOT NULL)
      GROUP BY film_id, member_id
    ), ours AS (SELECT film_id, COUNT(*) AS raters, AVG(average) AS average FROM voices GROUP BY film_id)
    SELECT f.tmdb_id AS tmdbId, f.title, f.release_date AS releaseDate, f.poster_path AS posterPath,
      f.vote_count AS voteCount, f.vote_average AS voteAverage, COALESCE(ours.raters, 0) AS raters,
      ours.average AS ratersAverage
    FROM mine JOIN films f ON f.tmdb_id = mine.film_id LEFT JOIN ours ON ours.film_id = mine.film_id
    ORDER BY mine.seen DESC NULLS LAST, mine.added DESC`;
  return (await db.prepare(sql).bind(memberId).all<ReviewedFilm>()).results;
}

function writeReview(db: D1Database, entryId: string, memberId: string, body: string, now: number) {
  const own = 'SELECT id FROM diary_entries WHERE id = ? AND member_id = ?';
  if (!body) return db.prepare(`DELETE FROM reviews WHERE entry_id IN (${own})`).bind(entryId, memberId);
  const sql = `INSERT INTO reviews (entry_id, body, updated_at) SELECT id, ?, ? FROM diary_entries
    WHERE id = ? AND member_id = ?
    ON CONFLICT (entry_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`;
  return db.prepare(sql).bind(body, now, entryId, memberId);
}

export async function createEntry(
  db: D1Database,
  id: string,
  memberId: string,
  filmId: number,
  viewing: Viewing,
  now: number,
  scores: D1PreparedStatement[] = [],
) {
  const { watchedOn, rating, handRating, review } = viewing;
  const sql = `INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, hand_rating, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'app', ?)`;
  await db.batch([
    db.prepare(sql).bind(id, memberId, filmId, watchedOn, rating, handRating, now),
    writeReview(db, id, memberId, review, now),
    ...scores,
  ]);
}

/** Changes a viewing of this member, and nobody else's: every statement names them. */
export async function updateEntry(
  db: D1Database,
  id: string,
  memberId: string,
  viewing: Viewing,
  now: number,
  scores: D1PreparedStatement[] = [],
) {
  const { watchedOn, rating, handRating, review } = viewing;
  const sql = 'UPDATE diary_entries SET watched_on = ?, rating = ?, hand_rating = ? WHERE id = ? AND member_id = ?';
  const entry = db.prepare(sql).bind(watchedOn, rating, handRating, id, memberId);
  await db.batch([entry, writeReview(db, id, memberId, review, now), ...scores]);
}

export async function deleteEntry(db: D1Database, id: string, memberId: string) {
  await db.prepare('DELETE FROM diary_entries WHERE id = ? AND member_id = ?').bind(id, memberId).run();
}
