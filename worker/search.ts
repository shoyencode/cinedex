import { Refused } from './auth/refused';
import type { Env } from './env';
import { popularTmdb, searchTmdb, shown } from './tmdb';

/** Searches films by title. Nothing is stored: neither the text nor the results. */
export async function searchFilms(env: Env, body: Record<string, unknown>) {
  const title = typeof body.query === 'string' ? body.query.trim() : '';
  if (!title || title.length > 100) throw new Refused(400, 'query');
  return (await searchTmdb(env, title)).map(shown);
}

// One list for every member, kept a few hours in the memory of the Worker: it is not worth a table.
export const popularLife = 6 * 60 * 60 * 1000;
let popular: { films: ReturnType<typeof shown>[]; at: number } | undefined;

export async function popularFilms(env: Env, now: number) {
  if (!popular || now - popular.at >= popularLife) popular = { films: (await popularTmdb(env)).map(shown), at: now };
  return popular.films;
}
