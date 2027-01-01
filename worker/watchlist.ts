// The films a member wants to see: filled from a Letterboxd export, never a viewing.
import { Refused } from './auth/refused';
import { addToWatchlist, watchlistOf } from './data/watchlist';
import type { Env } from './env';
import { filmLife, refreshFilms } from './films';
import { findInOrder, rowsPerRequest, titled } from './import';
import { shown, type TmdbFilm } from './tmdb';

/** The list of a member, after fetching again those of its films that are too old. */
export async function toSee(env: Env, memberId: string, now: number) {
  let films = await watchlistOf(env.DB, memberId);
  const stale = films.filter((film) => film.fetchedAt < now - filmLife).map((film) => film.tmdbId);
  if (stale.length) {
    await refreshFilms(env, stale, now);
    films = await watchlistOf(env.DB, memberId);
  }
  return films.map(shown);
}

/** Puts on the list the first rows of the request. The answer says the same things as that of the import. */
export async function importToSee(env: Env, memberId: string, body: Record<string, unknown>, now: number) {
  const { rows } = body;
  if (!Array.isArray(rows) || rows.length > rowsPerRequest) throw new Refused(400, 'body');
  const { found, retryAfter } = await findInOrder(env, rows, async (row, search) => {
    const film = titled(row);
    return film ? search(film.name, film.year) : 'values';
  });
  const films: TmdbFilm[] = [];
  const refused: number[] = [];
  const reasons: ('values' | 'none' | 'several')[] = [];
  const chosen = new Map<number, ReturnType<typeof shown>>();
  for (const [index, result] of found.entries()) {
    if (typeof result === 'string') {
      refused.push(index);
      reasons.push(result);
      continue;
    }
    films.push(result.film);
    if (result.chosen) chosen.set(result.film.tmdbId, shown(result.film));
  }
  if (films.length) await addToWatchlist(env.DB, memberId, films, now);
  return { processed: found.length, refused, reasons, chosen: [...chosen.values()], retryAfter };
}
