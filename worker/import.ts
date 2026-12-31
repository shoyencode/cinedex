// The import of a Letterboxd export: finds the film of each row, then adds the viewings.
import { Refused } from './auth/refused';
import { type Imported, importViewings, reviewsOfFilms } from './data/import';
import { halfStars, reviewLength, watchedDate } from './diary';
import type { Env } from './env';
import { filmFromTmdb, searchTmdb, TmdbBusy, type TmdbFilm } from './tmdb';

// Each row costs 3 calls to TMDB at most, and one request of the free tier of Workers can make 50.
export const rowsPerRequest = 16;
// Workers holds 6 outgoing connections: 3 rows ask 2 searches each.
const atOnce = 3;

/** A title without its case, accents and punctuation. */
function plain(title: string) {
  const words = title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return words.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || title.trim();
}

/** The title and year that name the film of a row, or null when one is missing. */
export function titled(row: unknown) {
  if (!row || typeof row !== 'object') return null;
  const { name, year } = row as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim() || name.length > 300) return null;
  if (typeof year !== 'string' || !/^\d{4}$/.test(year)) return null;
  return { name: name.trim(), year: Number(year) };
}

/** The values of a row as the diary takes them, or null when its rules refuse one of them. */
function checked(row: unknown, now: number) {
  const film = titled(row);
  if (!film) return null;
  const { review, ...values } = row as Record<string, unknown>;
  if (typeof review !== 'string' || review.length > reviewLength) return null;
  try {
    return {
      ...film,
      // Only a row marked as undated may lack a date.
      watchedOn: values.undated === true && values.watchedOn === '' ? null : watchedDate(values.watchedOn, now),
      rating: halfStars(values.rating),
      review: review.trim() ? review : '',
    };
  } catch (error) {
    if (error instanceof Refused) return null;
    throw error;
  }
}

/**
 * The only film of this name and year, or null when there is none or several: a row is never guessed. A film answers
 * to its French, English or original title, so TMDB is searched in both languages.
 */
async function findByName(env: Env, name: string, year: number): Promise<TmdbFilm | null> {
  const wanted = plain(name);
  const [french, english] = await Promise.all(
    ['fr-FR', 'en-US'].map(async (language) => {
      const films = await searchTmdb(env, name, { language, primary_release_year: String(year) });
      return films.filter(
        (film) =>
          film.releaseDate?.startsWith(String(year)) &&
          [film.title, film.originalTitle].some((title) => plain(title) === wanted),
      );
    }),
  );
  const ids = new Set([...(french ?? []), ...(english ?? [])].map((film) => film.tmdbId));
  const [id] = ids;
  if (ids.size !== 1 || id === undefined) return null;
  // What is kept of a film is in French.
  return french?.find((film) => film.tmdbId === id) ?? stillThere(env, id);
}

/** The film of this number, or null when TMDB still lists it in a search but no longer has it. */
async function stillThere(env: Env, id: number) {
  try {
    return await filmFromTmdb(env, id);
  } catch (error) {
    if (error instanceof Refused && error.code === 'film-unknown') return null;
    throw error;
  }
}

/** Finds the film of a title and year, asking TMDB once for those that several rows of a request name. */
export function finder(env: Env) {
  const searches = new Map<string, Promise<TmdbFilm | null>>();
  return (name: string, year: number) => {
    const key = `${year} ${plain(name)}`;
    const search = searches.get(key) ?? findByName(env, name, year);
    searches.set(key, search);
    return search;
  };
}

/**
 * Looks up each row, a few at a time, in their order. `found` stops before the first row that TMDB was too busy for,
 * and `retryAfter` then says how long to wait.
 */
export async function findInOrder<T>(rows: unknown[], find: (row: unknown) => Promise<T>) {
  const found: T[] = [];
  let retryAfter: number | undefined;
  while (found.length < rows.length && retryAfter === undefined) {
    for (const result of await Promise.allSettled(rows.slice(found.length, found.length + atOnce).map(find))) {
      if (result.status === 'rejected') {
        if (!(result.reason instanceof TmdbBusy)) throw result.reason;
        retryAfter = result.reason.retryAfter;
        break;
      }
      found.push(result.value);
    }
  }
  return { found, retryAfter };
}

/**
 * Imports the first rows of the request. `processed` says how many are dealt with: fewer than sent when TMDB has too
 * many requests, and `retryAfter` then says how long to wait. `refused` are the places of the rows left out, and of
 * those without a date whose review could not be kept.
 */
export async function importRows(env: Env, memberId: string, body: Record<string, unknown>, now: number) {
  const { rows } = body;
  if (!Array.isArray(rows) || rows.length > rowsPerRequest) throw new Refused(400, 'body');
  const search = finder(env);
  const { found, retryAfter } = await findInOrder(rows, async (row) => {
    const values = checked(row, now);
    const film = values && (await search(values.name, values.year));
    return film && values && { film, values };
  });

  const films = new Map<number, TmdbFilm>();
  // One viewing per film and day: the first value stays, a later row only fills what is missing.
  const viewings = new Map<string, Imported>();
  const refused: number[] = [];
  const undatedReviews: { index: number; filmId: number; body: string }[] = [];
  for (const [index, result] of found.entries()) {
    if (!result) {
      refused.push(index);
      continue;
    }
    const { film, values } = result;
    const key = `${film.tmdbId} ${values.watchedOn}`;
    const first = viewings.get(key);
    films.set(film.tmdbId, film);
    if (values.watchedOn === null && values.review) {
      undatedReviews.push({ index, filmId: film.tmdbId, body: values.review });
    }
    viewings.set(key, {
      id: first?.id ?? crypto.randomUUID(),
      filmId: film.tmdbId,
      watchedOn: values.watchedOn,
      rating: first?.rating ?? values.rating,
      review: first?.review || values.review,
    });
  }
  // Dated viewings first: a viewing without a date is only added for a film that the diary still does not have.
  const all = [...viewings.values()];
  for (const group of [all.filter((v) => v.watchedOn !== null), all.filter((v) => v.watchedOn === null)]) {
    if (group.length) await importViewings(env.DB, memberId, [...films.values()], group, now);
  }
  if (undatedReviews.length) {
    const ids = undatedReviews.map((review) => review.filmId);
    const kept = await reviewsOfFilms(env.DB, memberId, ids);
    // A review is lost when no viewing of its film holds its text.
    for (const { index, filmId, body } of undatedReviews) {
      if (!kept.some((one) => one.filmId === filmId && one.body.trim() === body.trim())) refused.push(index);
    }
  }
  return { processed: found.length, refused, retryAfter };
}
