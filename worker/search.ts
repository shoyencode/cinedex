import { Refused } from './auth/refused';
import type { Env } from './env';
import { searchTmdb, shown } from './tmdb';

/** Searches films by title. Nothing is stored: neither the text nor the results. */
export async function searchFilms(env: Env, body: Record<string, unknown>) {
  const title = typeof body.query === 'string' ? body.query.trim() : '';
  if (!title || title.length > 100) throw new Refused(400, 'query');
  return (await searchTmdb(env, title)).map(shown);
}
