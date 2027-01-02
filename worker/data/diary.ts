// Films, diary entries and reviews. Every value is bound, never written into the SQL.
import type { TmdbFilm } from '../tmdb';
import {
  bothReviews,
  hasReview,
  heartedBy,
  heartsOf,
  readable,
  reviewText,
  reviewVisibility,
  type Visibility,
} from './reviews';

/** `handRating` keeps the note set by hand while category scores replace it in `rating`. */
export type Viewing = {
  watchedOn: string | null;
  rating: number | null;
  handRating: number | null;
  review: string;
  /** Not said: a review stays where it is, and a new one is for all members. */
  visibility?: Visibility;
};

/**
 * A viewing with its film and review. `rating` is in half-stars. The review is empty when whoever looks may not read
 * it, and `visibility` is only there for its author. `hearts` is null without a review that whoever looks may read, and
 * `hearted` for its author, who cannot give one.
 */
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
  visibility: Visibility | null;
  hearts: number | null;
  hearted: number | null;
};

const select = `SELECT e.id, e.member_id AS memberId, f.tmdb_id AS tmdbId, f.title, f.release_date AS releaseDate,
    f.poster_path AS posterPath, f.fetched_at AS fetchedAt, f.genre_ids AS genreIds, e.watched_on AS watchedOn, e.rating,
    e.hand_rating AS handRating, CASE WHEN ${readable} THEN ${reviewText} END AS review,
    CASE WHEN e.member_id = ?1 THEN ${reviewVisibility} END AS visibility,
    CASE WHEN ${hasReview} AND ${readable} THEN ${heartsOf} END AS hearts,
    CASE WHEN e.member_id <> ?1 AND ${hasReview} AND ${readable} THEN ${heartedBy} END AS hearted
  FROM diary_entries e JOIN films f ON f.tmdb_id = e.film_id ${bothReviews}`;

/** The viewings of a member as `viewer` may read them, the latest first; those without a date last. */
export async function entriesOf(db: D1Database, memberId: string, viewer: string) {
  const sql = `${select} WHERE e.member_id = ?2 ORDER BY e.watched_on DESC NULLS LAST, e.created_at DESC, e.id`;
  return (await db.prepare(sql).bind(viewer, memberId).all<Entry>()).results;
}

export function findEntry(db: D1Database, id: string, viewer: string) {
  return db.prepare(`${select} WHERE e.id = ?2`).bind(viewer, id).first<Entry>();
}

export function findFilm(db: D1Database, tmdbId: number) {
  const sql = `SELECT tmdb_id AS tmdbId, title, release_date AS releaseDate, poster_path AS posterPath,
    fetched_at AS fetchedAt, genre_ids AS genreIds, vote_count AS voteCount, vote_average AS voteAverage
    FROM films WHERE tmdb_id = ?`;
  return db.prepare(sql).bind(tmdbId).first<{
    tmdbId: number;
    title: string | null;
    releaseDate: string | null;
    posterPath: string | null;
    fetchedAt: number;
    genreIds: string | null;
    voteCount: number | null;
    voteAverage: number | null;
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
 * many members rated the film and `ratersAverage` the average of their own averages: triggers of the database keep
 * them, so that showing a card never reads the ratings of the others.
 */
export async function reviewedFilms(db: D1Database, memberId: string) {
  const sql = `SELECT f.tmdb_id AS tmdbId, f.title, f.release_date AS releaseDate, f.poster_path AS posterPath,
    f.vote_count AS voteCount, f.vote_average AS voteAverage, COALESCE(o.raters, 0) AS raters,
    o.average AS ratersAverage
    FROM diary_entries e ${bothReviews}
    JOIN films f ON f.tmdb_id = e.film_id LEFT JOIN film_ratings o ON o.film_id = e.film_id
    WHERE e.member_id = ? AND e.rating IS NOT NULL AND ${hasReview}
    GROUP BY f.tmdb_id ORDER BY MAX(e.watched_on) DESC NULLS LAST, MAX(e.created_at) DESC`;
  return (await db.prepare(sql).bind(memberId).all<ReviewedFilm>()).results;
}

/**
 * Puts the review in the place of its visibility and takes it from the other. All in the batch of the viewing, so the
 * text is never in both nor lost, and a visibility not said is read where it is written: no other save comes between.
 */
function writeReview(db: D1Database, entryId: string, memberId: string, viewing: Viewing, now: number) {
  const { review, visibility } = viewing;
  const own = 'SELECT id FROM diary_entries WHERE id = ? AND member_id = ?';
  const remove = (table: string, also = '') =>
    db.prepare(`DELETE FROM ${table} WHERE entry_id IN (${own}) ${also}`).bind(entryId, memberId);
  // A viewing without a review has no heart. A change of text or of readers keeps them.
  if (!review) return [remove('reviews'), remove('friend_reviews'), remove('hearts')];
  const write = (table: string, where = '') =>
    db
      .prepare(
        `INSERT INTO ${table} (entry_id, body, updated_at) SELECT id, ?, ? FROM diary_entries
        WHERE id = ? AND member_id = ? ${where}
        ON CONFLICT (entry_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
      )
      .bind(review, now, entryId, memberId);
  const kept = 'EXISTS (SELECT 1 FROM friend_reviews k WHERE k.entry_id = diary_entries.id)';
  // First: a viewing that gets a review starts with no heart, even after an older version emptied one and left them.
  const fresh = remove(
    'hearts',
    'AND entry_id NOT IN (SELECT entry_id FROM reviews) AND entry_id NOT IN (SELECT entry_id FROM friend_reviews)',
  );
  if (visibility === 'friends') return [fresh, remove('reviews'), write('friend_reviews')];
  if (visibility === 'members') {
    // Chosen by the author: an import may open the reviews of this film again, unless another is kept for friends.
    const forget = `DELETE FROM films_kept_for_friends WHERE member_id = ?2
      AND film_id = (SELECT film_id FROM diary_entries WHERE id = ?1 AND member_id = ?2)
      AND NOT EXISTS (SELECT 1 FROM diary_entries e WHERE e.member_id = ?2
        AND e.film_id = films_kept_for_friends.film_id AND e.reviewed_for_friends = 1)`;
    return [fresh, remove('friend_reviews'), write('reviews'), db.prepare(forget).bind(entryId, memberId)];
  }
  return [
    fresh,
    write('friend_reviews', `AND ${kept}`),
    remove('reviews', 'AND entry_id IN (SELECT entry_id FROM friend_reviews)'),
    write('reviews', `AND NOT ${kept}`),
  ];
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
  const { watchedOn, rating, handRating } = viewing;
  const sql = `INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, hand_rating, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'app', ?)`;
  await db.batch([
    db.prepare(sql).bind(id, memberId, filmId, watchedOn, rating, handRating, now),
    ...writeReview(db, id, memberId, viewing, now),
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
  const { watchedOn, rating, handRating } = viewing;
  const sql = 'UPDATE diary_entries SET watched_on = ?, rating = ?, hand_rating = ? WHERE id = ? AND member_id = ?';
  const entry = db.prepare(sql).bind(watchedOn, rating, handRating, id, memberId);
  await db.batch([entry, ...writeReview(db, id, memberId, viewing, now), ...scores]);
}

export async function deleteEntry(db: D1Database, id: string, memberId: string) {
  await db.prepare('DELETE FROM diary_entries WHERE id = ? AND member_id = ?').bind(id, memberId).run();
}
