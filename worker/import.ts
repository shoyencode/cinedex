// The import of a Letterboxd export: finds the film of each row, then adds the viewings.
import { Refused } from './auth/refused';
import { type Imported, importViewings, reviewsOfFilms } from './data/import';
import { halfStars, reviewLength, watchedDate } from './diary';
import type { Env } from './env';
import { filmWithYears, searchTmdb, shown, TmdbBusy, type TmdbFilm } from './tmdb';

const rowsPerRequest = 16;
// One request of the free tier of Workers can make 50 calls: the rows that no longer fit wait for the next one.
const callsPerRequest = 50;
// Workers holds 6 outgoing connections: 3 rows ask 2 searches each.
const atOnce = 3;

/** A title without its case, accents and punctuation. */
function plain(title: string) {
  const words = title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return words.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || title.trim();
}

/** The values of a row as the diary takes them, or null when its rules refuse one of them. */
function checked(row: Record<string, unknown>, now: number) {
  const { name, year, review } = row;
  if (typeof name !== 'string' || !name.trim() || name.length > 300) return null;
  if (typeof year !== 'string' || !/^\d{4}$/.test(year)) return null;
  if (typeof review !== 'string' || review.length > reviewLength) return null;
  try {
    return {
      name: name.trim(),
      year: Number(year),
      // Only a row marked as undated may lack a date.
      watchedOn: row.undated === true && row.watchedOn === '' ? null : watchedDate(row.watchedOn, now),
      rating: halfStars(row.rating),
      review: review.trim() ? review : '',
    };
  } catch (error) {
    if (error instanceof Refused) return null;
    throw error;
  }
}

/** Why a row is left out. */
type Reason = 'none' | 'several' | 'values' | 'review';

// The two thresholds of docs/DECISIONS.md (2027-01-01): among films of the same name, one is taken when it has at least `known` votes on TMDB, and `clear` times those of
// all the others together.
const known = 100;
const clear = 50;
const votes = (film: TmdbFilm) => film.voteCount ?? 0;

/** The film that a name stands for among these, or undefined when there is none or a doubt remains. */
function settled(films: TmdbFilm[]) {
  const [first, ...others] = [...films].sort((a, b) => votes(b) - votes(a));
  const rivals = others.reduce((sum, film) => sum + votes(film), 0);
  return !others.length || (first && votes(first) >= known && votes(first) >= clear * rivals) ? first : undefined;
}

/**
 * The films of this year that answer to this name by their French, English or original title, so TMDB is searched in
 * both languages. `inFrench` holds the numbers of those whose data is in French.
 */
async function namesakes(env: Env, name: string, year: number) {
  const wanted = plain(name);
  const [french = [], english = []] = await Promise.all(
    ['fr-FR', 'en-US'].map(async (language) => {
      const films = await searchTmdb(env, name, { language, primary_release_year: String(year) });
      return films.filter(
        (film) =>
          film.releaseDate?.startsWith(String(year)) &&
          [film.title, film.originalTitle].some((title) => plain(title) === wanted),
      );
    }),
  );
  const inFrench = new Set(french.map((film) => film.tmdbId));
  return { films: [...french, ...english.filter((film) => !inFrench.has(film.tmdbId))], inFrench };
}

// What one name can cost: two searches for its year, two for the next one, and the page of a film of each.
const callsPerName = 6;

/**
 * The film of this name and year, or why there is none: a doubt is never settled by a guess. TMDB may date a film
 * first shown at a festival one year later than Letterboxd: such a film only counts when TMDB also records a release
 * in the year asked. `chosen` says that it has namesakes. `count` is told of each call to TMDB.
 */
async function findByName(env: Env, name: string, year: number, count: (calls: number) => void) {
  count(2);
  const { films, inFrench } = await namesakes(env, name, year);
  let film = settled(films);
  let several = films.length > 1;
  if (!film || votes(film) < known) {
    count(2);
    const later = (await namesakes(env, name, year + 1)).films.sort((a, b) => votes(b) - votes(a));
    if (later[0]) {
      count(1);
      const page = await stillThere(env, later[0].tmdbId);
      if (page?.releaseYears.includes(year)) {
        const all = [...films, ...later];
        several = all.length > 1;
        film = settled(all);
        // Its page is already in French.
        if (film?.tmdbId === page.tmdbId) return { film: page, chosen: several };
      }
    }
  }
  if (!film) return several ? 'several' : 'none';
  // What is kept of a film is in French.
  if (!inFrench.has(film.tmdbId)) {
    count(1);
    const page = await stillThere(env, film.tmdbId);
    if (!page) return 'none';
    film = page;
  }
  return { film, chosen: several };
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

/**
 * Imports the first rows of the request. `processed` says how many are dealt with: fewer than sent when the calls of
 * one request are used up, or when TMDB has too many requests, and `retryAfter` then says how long to wait. `refused`
 * are the places of the rows left out, and of those without a date whose review could not be kept; `reasons` says why,
 * in the same order. `chosen` are the films taken among several of the same name, for the member to check.
 */
export async function importRows(env: Env, memberId: string, body: Record<string, unknown>, now: number) {
  const { rows } = body;
  if (!Array.isArray(rows) || rows.length > rowsPerRequest) throw new Refused(400, 'body');
  let calls = 0;
  const count = (more: number) => {
    calls += more;
  };
  const searches = new Map<string, ReturnType<typeof findByName>>();
  const find = async (row: unknown) => {
    const values = row && typeof row === 'object' ? checked(row as Record<string, unknown>, now) : null;
    if (!values) return 'values';
    const key = `${values.year} ${plain(values.name)}`;
    const search = searches.get(key) ?? findByName(env, values.name, values.year, count);
    searches.set(key, search);
    const found = await search;
    return typeof found === 'string' ? found : { ...found, values };
  };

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
  let processed = 0;
  let retryAfter: number | undefined;
  while (processed < rows.length && retryAfter === undefined && calls + atOnce * callsPerName <= callsPerRequest) {
    for (const result of await Promise.allSettled(rows.slice(processed, processed + atOnce).map(find))) {
      if (result.status === 'rejected') {
        if (!(result.reason instanceof TmdbBusy)) throw result.reason;
        retryAfter = result.reason.retryAfter;
        break;
      }
      if (typeof result.value === 'string') refuse(processed, result.value);
      else {
        const { film, values } = result.value;
        const key = `${film.tmdbId} ${values.watchedOn}`;
        const first = viewings.get(key);
        films.set(film.tmdbId, film);
        if (result.value.chosen) chosen.set(film.tmdbId, shown(film));
        if (values.watchedOn === null && values.review) {
          undatedReviews.push({ index: processed, filmId: film.tmdbId, body: values.review });
        }
        viewings.set(key, {
          id: first?.id ?? crypto.randomUUID(),
          filmId: film.tmdbId,
          watchedOn: values.watchedOn,
          rating: first?.rating ?? values.rating,
          review: first?.review || values.review,
        });
      }
      processed += 1;
    }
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
  return { processed, refused, reasons, chosen: [...chosen.values()], retryAfter };
}
