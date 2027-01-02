import { requireOwnEntry } from './auth/access';
import { Refused } from './auth/refused';
import { applies, formCategories } from './categories';
import { categoriesOf, type Score, scoresOf, writeScore } from './data/categories';
import { createEntry, deleteEntry, type Entry, entriesOf, findFilm, saveFilm, updateEntry } from './data/diary';
import { cardViewings, type Visibility } from './data/reviews';
import type { Env } from './env';
import { filmLife, refreshFilms } from './films';
import { filmFromTmdb, shown } from './tmdb';

export const reviewLength = 5000;

/** A date as "2026-03-12", that exists and is not after tomorrow (a member may be a time zone ahead). */
export function watchedDate(value: unknown, now: number) {
  const text = typeof value === 'string' ? value : '';
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(text) : Number.NaN;
  const exists = !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
  if (!exists || text < '1888-01-01' || time > now + 24 * 60 * 60 * 1000) throw new Refused(400, 'date');
  return text;
}

/** From "3,5" or "3.5" stars to 7 half-stars. Empty: no rating. */
export function halfStars(value: unknown) {
  const text = typeof value === 'string' ? value.trim().replace(',', '.') : '';
  if (!text) return null;
  const halves = Number(text) * 2;
  if (!Number.isInteger(halves) || halves < 1 || halves > 10) throw new Refused(400, 'rating');
  return halves;
}

/** `undated`: the viewing changed has no date, and may stay so. */
function viewing(body: Record<string, unknown>, now: number, undated = false) {
  const review = typeof body.review === 'string' ? body.review.trim() : '';
  if (review.length > reviewLength) throw new Refused(400, 'review');
  const watchedOn = undated && body.watchedOn === '' ? null : watchedDate(body.watchedOn, now);
  // Not sent by a form that shows an untouched « Tous les membres »: one left open cannot undo a later limit.
  const { visibility } = body;
  if (visibility !== undefined && visibility !== 'friends' && visibility !== 'members')
    throw new Refused(400, 'review');
  return { watchedOn, rating: halfStars(body.rating), review, visibility: visibility as Visibility | undefined };
}

/** The scores a request sets, in half-stars; null removes one. */
function sentScores(body: Record<string, unknown>) {
  return Object.entries(body.scores ?? {}).map(([id, value]) => {
    if (typeof value !== 'string') throw new Refused(400, 'rating');
    return [id, halfStars(value)] as const;
  });
}

/**
 * The note of a viewing, and the statements that save its scores. With a score it is their average, rounded to the
 * nearest half star, a tie upwards, and the one set by hand is kept aside; without any it is the one set by hand. A
 * category that the request does not name keeps its score.
 */
async function scored(
  db: D1Database,
  memberId: string,
  entryId: string,
  genreIds: string | null,
  sent: ReturnType<typeof sentScores>,
  byHand: number | null,
  handRating: unknown,
  before?: Pick<Entry, 'rating' | 'handRating'>,
) {
  const [categories, all] = await Promise.all([categoriesOf(db, memberId), scoresOf(db, memberId)]);
  const scores = new Map(all.filter((s) => s.entryId === entryId).map((s) => [s.categoryId, s.score]));
  // With scores, the form sends the note to keep apart. One opened before it did sends none: what was there stays.
  const had = scores.size ? before?.handRating : before?.rating;
  const kept = handRating === undefined ? (byHand ?? had ?? null) : halfStars(handRating);
  const writes = sent.map(([id, score]) => {
    const category = categories.find((one) => one.id === id);
    if (!category) throw new Refused(404, 'category-unknown');
    if (score === null) scores.delete(id);
    else {
      const open = category.deletedAt === null && applies(category, JSON.parse(genreIds ?? '[]'));
      if (!open && !scores.has(id)) throw new Refused(400, 'category-closed');
      scores.set(id, score);
    }
    return writeScore(db, entryId, memberId, id, score);
  });
  const total = [...scores.values()].reduce((sum, score) => sum + score, 0);
  const note = scores.size
    ? { rating: Math.round(total / scores.size), handRating: kept }
    : { rating: byHand, handRating: null };
  return { note, writes };
}

function toShown(entry: Entry, scores: Score[]) {
  return {
    id: entry.id,
    film: shown(entry),
    watchedOn: entry.watchedOn,
    rating: entry.rating === null ? null : entry.rating / 2,
    review: entry.review ?? '',
    ...(entry.visibility && { visibility: entry.visibility }),
    ...(entry.hearts !== null && { hearts: entry.hearts }),
    ...(entry.hearted !== null && { hearted: !!entry.hearted }),
    scores: scores
      .filter((score) => score.entryId === entry.id)
      .map(({ categoryId, name, score, deletedAt }) => ({
        id: categoryId,
        name,
        score: score / 2,
        deleted: deletedAt !== null,
      })),
  };
}

/** The viewings of a member, after fetching again those of their films that are too old. */
export async function diaryOf(env: Env, memberId: string, viewer: string, now: number) {
  let entries = await entriesOf(env.DB, memberId, viewer);
  const stale = entries.filter((entry) => entry.fetchedAt < now - filmLife).map((entry) => entry.tmdbId);
  if (stale.length) {
    await refreshFilms(env, stale, now);
    entries = await entriesOf(env.DB, memberId, viewer);
  }
  const scores = await scoresOf(env.DB, memberId);
  return entries.map((entry) => toShown(entry, scores));
}

export async function addViewing(env: Env, memberId: string, body: Record<string, unknown>, now: number) {
  const filmId = body.filmId;
  if (typeof filmId !== 'number' || !Number.isSafeInteger(filmId) || filmId < 1) throw new Refused(400, 'film');
  const values = viewing(body, now);
  const sent = sentScores(body);
  if (!(await findFilm(env.DB, filmId))?.title) await saveFilm(env.DB, await filmFromTmdb(env, filmId), now);
  const id = crypto.randomUUID();
  const genreIds = (await findFilm(env.DB, filmId))?.genreIds ?? null;
  const { note, writes } = await scored(env.DB, memberId, id, genreIds, sent, values.rating, body.handRating);
  await createEntry(env.DB, id, memberId, filmId, { ...values, ...note }, now, writes);
  const earns = note.rating !== null && !!values.review;
  return { id, newCard: earns && (await cardViewings(env.DB, filmId, memberId)) === 1 };
}

export async function ownViewing(env: Env, memberId: string, entryId: string) {
  const entry = await requireOwnEntry(env.DB, entryId, memberId);
  const scores = (await scoresOf(env.DB, memberId)).filter((score) => score.entryId === entryId);
  const categories = await formCategories(env.DB, memberId, JSON.parse(entry.genreIds ?? '[]'), scores);
  // The note kept aside is for its author only: the diaries that members see of each other do not have it.
  const handRating = entry.handRating === null ? null : entry.handRating / 2;
  return { entry: { ...toShown(entry, scores), handRating }, categories };
}

export async function changeViewing(
  env: Env,
  memberId: string,
  entryId: string,
  body: Record<string, unknown>,
  now: number,
) {
  const entry = await requireOwnEntry(env.DB, entryId, memberId);
  const values = viewing(body, now, entry.watchedOn === null);
  const sent = sentScores(body);
  const { genreIds } = entry;
  const { note, writes } = await scored(
    env.DB,
    memberId,
    entryId,
    genreIds,
    sent,
    values.rating,
    body.handRating,
    entry,
  );
  await updateEntry(env.DB, entryId, memberId, { ...values, ...note }, now, writes);
  // Not new if this viewing, or another one of the film, had earned the card already.
  const earns = note.rating !== null && !!values.review && (entry.rating === null || !entry.review);
  return { newCard: earns && (await cardViewings(env.DB, entry.tmdbId, memberId)) === 1 };
}

export async function removeViewing(env: Env, memberId: string, entryId: string) {
  await requireOwnEntry(env.DB, entryId, memberId);
  await deleteEntry(env.DB, entryId, memberId);
  return {};
}
