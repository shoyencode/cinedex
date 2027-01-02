import { Refused } from './auth/refused';
import type { Env } from './env';
import { yearsLater } from './import';
import { popularTmdb, searchTmdb, shown } from './tmdb';

/**
 * Searches films by title. Nothing is stored: neither the text nor the results. With a year, that of a row to settle by
 * hand, the films of that year and of those the import looks at after it come first: a common word has far more
 * films than the one page of results that TMDB gives.
 */
export async function searchFilms(env: Env, body: Record<string, unknown>) {
  const title = typeof body.query === 'string' ? body.query.trim() : '';
  if (!title || title.length > 100) throw new Refused(400, 'query');
  const { year } = body;
  if (year !== undefined && (typeof year !== 'string' || !/^\d{4}$/.test(year))) throw new Refused(400, 'query');
  const years = year === undefined ? [] : Array.from({ length: yearsLater + 1 }, (_, later) => Number(year) + later);
  const lists = await Promise.all([
    ...years.map((one) => searchTmdb(env, title, { primary_release_year: String(one) })),
    searchTmdb(env, title),
  ]);
  // A film found twice keeps its first place.
  return [...new Map(lists.flat().map((film) => [film.tmdbId, film])).values()].map(shown);
}

// One list for every member, kept a few hours in the memory of the Worker: it is not worth a table.
export const popularLife = 6 * 60 * 60 * 1000;
let popular: { films: ReturnType<typeof shown>[]; at: number } | undefined;

export async function popularFilms(env: Env, now: number) {
  if (!popular || now - popular.at >= popularLife) popular = { films: (await popularTmdb(env)).map(shown), at: now };
  return popular.films;
}
