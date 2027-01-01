// The import of a Letterboxd export: finds the film of each row, then adds the viewings.
import { Refused } from './auth/refused';
import { type Imported, importViewings, reviewsOfFilms } from './data/import';
import { halfStars, reviewLength, watchedDate } from './diary';
import type { Env } from './env';
import { filmWithYears, searchSeries, searchTmdb, shown, TmdbBusy, type TmdbFilm } from './tmdb';

export const rowsPerRequest = 16;
// One request of the free tier of Workers can make 50 calls: the rows that no longer fit wait for the next one.
const callsPerRequest = 50;
// Workers holds 6 outgoing connections: 3 rows ask 2 searches each. A name costs 13 calls at most, so the first 3
// rows of a request always fit.
const atOnce = 3;

/** The calls of this request are used up. */
class OutOfCalls extends Error {}

/** A title without its case, accents and punctuation. */
function plain(title: string) {
  const words = title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return words.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || title.trim();
}

/**
 * What names the film of a row: its number on TMDB when the member chose it by hand, otherwise its title and year.
 * Null when neither does.
 */
export function titled(row: unknown): { name: string; year: number; filmId?: number } | null {
  if (!row || typeof row !== 'object') return null;
  const { name, year, filmId } = row as Record<string, unknown>;
  if (filmId !== undefined) {
    return typeof filmId === 'number' && Number.isSafeInteger(filmId) && filmId > 0
      ? { name: '', year: 0, filmId }
      : null;
  }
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

/** Why a row is left out. */
type Reason = 'none' | 'several' | 'series' | 'values' | 'review';

// The two thresholds of docs/DECISIONS.md (2027-01-01): among films of the same name, one is taken when it has at least `known` votes on TMDB, and `clear` times those of
// all the others together.
const known = 100;
const clear = 50;
// How far TMDB may date a film after the file, and how many films of each such year have their releases looked up.
export const yearsLater = 2;
const pagesPerYear = 3;
const votes = (film: TmdbFilm) => film.voteCount ?? 0;

/** The film that a name stands for among these, or undefined when there is none or a doubt remains. */
function settled(films: TmdbFilm[]) {
  const [first, ...others] = [...films].sort((a, b) => votes(b) - votes(a));
  const rivals = others.reduce((sum, film) => sum + votes(film), 0);
  return !others.length || (first && votes(first) >= known && votes(first) >= clear * rivals) ? first : undefined;
}

/**
 * The films TMDB finds for this name in this year, searched in French and in English. `matching` gives those with a
 * French, English or original title that passes a test, in French when the French search has them: `inFrench`.
 */
async function ofYear(env: Env, name: string, year: number) {
  const [french = [], english = []] = await Promise.all(
    ['fr-FR', 'en-US'].map(async (language) => {
      const films = await searchTmdb(env, name, { language, primary_release_year: String(year) });
      return films.filter((film) => film.releaseDate?.startsWith(String(year)));
    }),
  );
  const inFrench = new Set(french.map((film) => film.tmdbId));
  const matching = (test: (title: string) => boolean) => {
    const passes = (film: TmdbFilm) => [film.title, film.originalTitle].some(test);
    const inEnglish = english.filter(passes);
    const ids = new Set(inEnglish.map((film) => film.tmdbId));
    const first = french.filter((film) => passes(film) || ids.has(film.tmdbId));
    return [...first, ...inEnglish.filter((film) => !inFrench.has(film.tmdbId))];
  };
  return { matching, inFrench };
}

/** Whether a title is this name followed by a subtitle, as « Name: the rest » or « Name - the rest ». */
function subtitled(title: string, wanted: string) {
  const parts = title.split(/(\s*:\s*|\s+[-–—]\s+)/);
  return parts.some((_, at) => at % 2 === 1 && plain(parts.slice(0, at).join('')) === wanted);
}

/**
 * The film of this name and year, or why there is none: a doubt is never settled by a guess. TMDB may date a film
 * first shown at a festival one or two years later than Letterboxd: such a film only counts when TMDB also records a
 * release in the year asked. When no film has this exact title, the only known one of that year with a subtitle is
 * taken. `chosen` says that the member should check the film. `count` is told of each call to TMDB before it is made.
 */
async function findByName(env: Env, name: string, year: number, count: (calls: number) => void) {
  const wanted = plain(name);
  const exact = (title: string) => plain(title) === wanted;
  count(2);
  const first = await ofYear(env, name, year);
  const inFrench = new Set(first.inFrench);
  // The films weighed against each other, and the pages already read, which are in French.
  let rivals = first.matching(exact);
  const pages = new Map<number, TmdbFilm>();
  let namesake = rivals.length > 0;
  let film = settled(rivals);
  for (let later = 1; later <= yearsLater && (!film || votes(film) < known); later++) {
    count(2);
    const next = await ofYear(env, name, year + later);
    for (const id of next.inFrench) inFrench.add(id);
    const found = next.matching(exact).sort((a, b) => votes(b) - votes(a));
    namesake ||= found.length > 0;
    const released: TmdbFilm[] = [];
    for (const one of found.slice(0, pagesPerYear)) {
      count(1);
      const page = await stillThere(env, one.tmdbId);
      if (!page?.releaseYears.includes(year)) continue;
      released.push(one);
      pages.set(one.tmdbId, page);
    }
    if (!released.length) continue;
    // Those not looked up have the fewest votes: they only weigh against the others.
    rivals = [...rivals, ...released, ...found.slice(pagesPerYear)];
    film = settled(rivals);
  }
  let longer = false;
  if (!film && !namesake) {
    rivals = first.matching((title) => subtitled(title, wanted)).filter((one) => votes(one) >= known);
    film = rivals.length === 1 ? rivals[0] : undefined;
    longer = true;
  }
  if (!film) {
    if (rivals.length > 1) return 'several';
    // A series is not kept: the member is told, rather than that nothing was found.
    count(1);
    return (await searchSeries(env, name, year)).some((titles) => titles.some(exact)) ? 'series' : 'none';
  }
  const chosen = longer || rivals.length > 1 || Number(film.releaseDate?.slice(0, 4)) - year > 1;
  const read = pages.get(film.tmdbId);
  if (read) return { film: read, chosen };
  // What is kept of a film is in French.
  if (!inFrench.has(film.tmdbId)) {
    count(1);
    const page = await stillThere(env, film.tmdbId);
    if (!page) return 'none';
    film = page;
  }
  return { film, chosen };
}

/** The film of this number, or null when TMDB still lists it in a search but no longer has it. */
async function stillThere(env: Env, id: number) {
  try {
    return await filmWithYears(env, id);
  } catch (error) {
    if (error instanceof Refused && error.code === 'film-unknown') return null;
    throw error;
  }
}

/** Finds the film that a row names, or says why there is none. */
type Search = (film: NonNullable<ReturnType<typeof titled>>) => ReturnType<typeof findByName>;

/**
 * Looks up each row, a few at a time, in their order, asking TMDB once for a name that several rows give. `found`
 * stops before the first row that needs a call more than one request can make, and before the first row that TMDB was too
 * busy for: `retryAfter` then says how long to wait.
 */
export async function findInOrder<T>(env: Env, rows: unknown[], find: (row: unknown, search: Search) => Promise<T>) {
  let calls = 0;
  const count = (more: number) => {
    if (calls + more > callsPerRequest) throw new OutOfCalls();
    calls += more;
  };
  const searches = new Map<string, ReturnType<Search>>();
  /** The film the member chose: nothing to weigh. */
  const picked = async (filmId: number) => {
    count(1);
    const film = await stillThere(env, filmId);
    return film ? { film, chosen: false } : 'none';
  };
  const search: Search = ({ name, year, filmId }) => {
    const key = filmId ? `#${filmId}` : `${year} ${plain(name)}`;
    const asked = searches.get(key) ?? (filmId ? picked(filmId) : findByName(env, name, year, count));
    searches.set(key, asked);
    return asked;
  };
  const found: T[] = [];
  let retryAfter: number | undefined;
  let full = false;
  while (found.length < rows.length && retryAfter === undefined && !full && calls < callsPerRequest) {
    const group = rows.slice(found.length, found.length + atOnce).map((row) => find(row, search));
    for (const result of await Promise.allSettled(group)) {
      if (result.status === 'rejected') {
        full = result.reason instanceof OutOfCalls;
        if (full) break;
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
 * Imports the first rows of the request. `processed` says how many are dealt with: fewer than sent when the calls of
 * one request are used up, or when TMDB has too many requests, and `retryAfter` then says how long to wait. `refused`
 * are the places of the rows left out, and of those without a date whose review could not be kept; `reasons` says why,
 * in the same order. `chosen` are the films taken without an exact match of their own, for the member to check.
 */
export async function importRows(env: Env, memberId: string, body: Record<string, unknown>, now: number) {
  const { rows } = body;
  if (!Array.isArray(rows) || rows.length > rowsPerRequest) throw new Refused(400, 'body');
  const { found, retryAfter } = await findInOrder(env, rows, async (row, search) => {
    const values = checked(row, now);
    if (!values) return 'values';
    const film = await search(values);
    return typeof film === 'string' ? film : { ...film, values };
  });

  const films = new Map<number, TmdbFilm>();
  // One viewing per film and day: the first value stays, a later row only fills what is missing.
  const viewings = new Map<string, Imported>();
  const refused: number[] = [];
  const reasons: Reason[] = [];
  const refuse = (index: number, reason: Reason) => {
    refused.push(index);
    reasons.push(reason);
  };
  const chosen = new Map<number, ReturnType<typeof shown>>();
  const undatedReviews: { index: number; filmId: number; body: string }[] = [];
  for (const [index, result] of found.entries()) {
    if (typeof result === 'string') {
      refuse(index, result);
      continue;
    }
    const { film, values } = result;
    const key = `${film.tmdbId} ${values.watchedOn}`;
    const first = viewings.get(key);
    films.set(film.tmdbId, film);
    if (result.chosen) chosen.set(film.tmdbId, shown(film));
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
      if (!kept.some((one) => one.filmId === filmId && one.body.trim() === body.trim())) refuse(index, 'review');
    }
  }
  return { processed: found.length, refused, reasons, chosen: [...chosen.values()], retryAfter };
}
