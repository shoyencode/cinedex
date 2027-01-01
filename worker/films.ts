// What we keep of a film, and for how long.
import { Refused } from './auth/refused';
import { clearFilms, filmsToRenew, findFilm, forgetFilm, saveFilm, staleFilms } from './data/diary';
import type { Env } from './env';
import { filmFromTmdb, shown } from './tmdb';

// TMDB's terms do not allow caching for longer than 6 months: films are fetched again after 5, to keep a margin.
export const filmLife = 150 * 24 * 60 * 60 * 1000;

// What could not be fetched again is cleared after 170 days: with the hourly task, and the 7 days during which
// Cloudflare can restore the database, nothing from TMDB is ever kept for 6 months.
export const filmLimit = 170 * 24 * 60 * 60 * 1000;

/** At most this many films are fetched again in one request, well under the limit of outgoing calls. */
const perRequest = 5;
/**
 * The same for the hourly task, which has the 50 calls of the free tier to itself: each film takes two, one to TMDB
 * and one to the database. In the 20 days between `filmLife` and `filmLimit`, that renews 9,600 films.
 */
const perRun = 20;

/**
 * Fetches again the films that are too old. A failure keeps what we have, to be tried at the next request:
 * a diary must still show when TMDB does not answer.
 */
export async function refreshFilms(env: Env, tmdbIds: number[], now: number, atMost = perRequest) {
  for (const tmdbId of [...new Set(tmdbIds)].slice(0, atMost)) {
    try {
      await saveFilm(env.DB, await filmFromTmdb(env, tmdbId), now);
    } catch (error) {
      // A film that TMDB removed must not hold back the others.
      if (!(error instanceof Refused && error.code === 'film-unknown')) return;
      await forgetFilm(env.DB, tmdbId, now);
    }
  }
}

/** The hourly task: refreshes the oldest films and those without their votes or average, then clears those still too old, whether anyone visits or not. */
export async function keepFilms(env: Env, now: number) {
  await refreshFilms(env, await filmsToRenew(env.DB, now - filmLife, perRun), now, perRun);
  await clearFilms(env.DB, now - filmLimit);
}

/** A few of the oldest films, so that those nobody looks at are refreshed too. */
export async function refreshOldest(env: Env, now: number) {
  await refreshFilms(env, await staleFilms(env.DB, now - filmLife, perRequest), now);
}

/** The film of the page that adds it to the diary, with its genres. Looking at it stores nothing new. */
export async function filmPage(env: Env, tmdbId: number, now: number) {
  const saved = await findFilm(env.DB, tmdbId);
  const withGenres = (row: NonNullable<typeof saved>) => ({
    film: shown(row),
    genreIds: JSON.parse(row.genreIds ?? '[]') as number[],
  });
  if (saved?.title && saved.fetchedAt >= now - filmLife) return withGenres(saved);
  if (saved) await refreshFilms(env, [tmdbId], now);
  const film = await findFilm(env.DB, tmdbId);
  if (film?.title) return withGenres(film);
  const fetched = await filmFromTmdb(env, tmdbId);
  return { film: shown(fetched), genreIds: fetched.genreIds };
}
