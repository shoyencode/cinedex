// The films that members want to see. Every statement names the member: a list is its member's alone.
import type { TmdbFilm } from '../tmdb';
import { saveFilms } from './import';

/** Puts the films on the list, those already there left as they are. */
export async function addToWatchlist(db: D1Database, memberId: string, films: TmdbFilm[], now: number) {
  const sql = `INSERT OR IGNORE INTO watchlist (member_id, film_id, created_at)
    SELECT ?, value ->> 'tmdbId', ? FROM json_each(?)`;
  await db.batch([saveFilms(db, films, now), db.prepare(sql).bind(memberId, now, JSON.stringify(films))]);
}

/** In the order in which they were put on the list. */
export async function watchlistOf(db: D1Database, memberId: string) {
  const sql = `SELECT f.tmdb_id AS tmdbId, f.title, f.release_date AS releaseDate, f.poster_path AS posterPath,
    f.fetched_at AS fetchedAt FROM watchlist w JOIN films f ON f.tmdb_id = w.film_id
    WHERE w.member_id = ? ORDER BY w.created_at, w.rowid`;
  const { results } = await db.prepare(sql).bind(memberId).all<{
    tmdbId: number;
    title: string | null;
    releaseDate: string | null;
    posterPath: string | null;
    fetchedAt: number;
  }>();
  return results;
}

export async function removeFromWatchlist(db: D1Database, memberId: string, filmId: number) {
  await db.prepare('DELETE FROM watchlist WHERE member_id = ? AND film_id = ?').bind(memberId, filmId).run();
}
