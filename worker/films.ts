// What we keep of a film, and for how long.
import { findFilm, saveFilm, staleFilms } from './data/diary';
import type { Env } from './env';
import { filmFromTmdb, shown } from './tmdb';

// TMDB's limit on caching is unverified: 5 months is a cautious choice, to check with the owner.
export const filmLife = 150 * 24 * 60 * 60 * 1000;

/** At most this many films are fetched again in one request, well under the limit of outgoing calls. */
const perRequest = 5;

/**
 * Fetches again the films that are too old. A failure keeps what we have, to be tried at the next request:
 * a diary must still show when TMDB does not answer.
 */
export async function refreshFilms(env: Env, tmdbIds: number[], now: number) {
  for (const tmdbId of [...new Set(tmdbIds)].slice(0, perRequest)) {
    try {
      await saveFilm(env.DB, await filmFromTmdb(env, tmdbId), now);
    } catch {
      return;
    }
  }
}

/** A few of the oldest films, so that those nobody looks at are refreshed too. */
export async function refreshOldest(env: Env, now: number) {
  await refreshFilms(env, await staleFilms(env.DB, now - filmLife, perRequest), now);
}

/** The film of the page that adds it to the diary. Looking at it stores nothing new. */
export async function filmPage(env: Env, tmdbId: number, now: number) {
  const saved = await findFilm(env.DB, tmdbId);
  if (saved && saved.fetchedAt >= now - filmLife) return shown(saved);
  if (saved) await refreshFilms(env, [tmdbId], now);
  return shown((await findFilm(env.DB, tmdbId)) ?? (await filmFromTmdb(env, tmdbId)));
}
