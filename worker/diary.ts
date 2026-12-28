import { requireOwnEntry } from './auth/access';
import { Refused } from './auth/refused';
import { createEntry, deleteEntry, type Entry, entriesOf, findFilm, saveFilm, updateEntry } from './data/diary';
import type { Env } from './env';
import { filmLife, refreshFilms } from './films';
import { filmFromTmdb, shown } from './tmdb';

const reviewLength = 5000;

/** A date as "2026-03-12", that exists and is not after tomorrow (a member may be a time zone ahead). */
function date(value: unknown, now: number) {
  const text = typeof value === 'string' ? value : '';
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(text) : Number.NaN;
  const exists = !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
  if (!exists || text < '1888-01-01' || time > now + 24 * 60 * 60 * 1000) throw new Refused(400, 'date');
  return text;
}

/** From "3,5" or "3.5" stars to 7 half-stars. Empty: no rating. */
function halfStars(value: unknown) {
  const text = typeof value === 'string' ? value.trim().replace(',', '.') : '';
  if (!text) return null;
  const halves = Number(text) * 2;
  if (!Number.isInteger(halves) || halves < 1 || halves > 10) throw new Refused(400, 'rating');
  return halves;
}

function viewing(body: Record<string, unknown>, now: number) {
  const review = typeof body.review === 'string' ? body.review.trim() : '';
  if (review.length > reviewLength) throw new Refused(400, 'review');
  return { watchedOn: date(body.watchedOn, now), rating: halfStars(body.rating), review };
}

function toShown(entry: Entry) {
  return {
    id: entry.id,
    film: shown(entry),
    watchedOn: entry.watchedOn,
    rating: entry.rating === null ? null : entry.rating / 2,
    review: entry.review ?? '',
  };
}

/** The viewings of a member, after fetching again those of their films that are too old. */
export async function diaryOf(env: Env, memberId: string, now: number) {
  let entries = await entriesOf(env.DB, memberId);
  const stale = entries.filter((entry) => entry.fetchedAt < now - filmLife).map((entry) => entry.tmdbId);
  if (stale.length) {
    await refreshFilms(env, stale, now);
    entries = await entriesOf(env.DB, memberId);
  }
  return entries.map(toShown);
}

export async function addViewing(env: Env, memberId: string, body: Record<string, unknown>, now: number) {
  const filmId = body.filmId;
  if (typeof filmId !== 'number' || !Number.isSafeInteger(filmId) || filmId < 1) throw new Refused(400, 'film');
  const values = viewing(body, now);
  if (!(await findFilm(env.DB, filmId))?.title) await saveFilm(env.DB, await filmFromTmdb(env, filmId), now);
  const id = crypto.randomUUID();
  await createEntry(env.DB, id, memberId, filmId, values, now);
  return { id };
}

export async function ownViewing(env: Env, memberId: string, entryId: string) {
  return toShown(await requireOwnEntry(env.DB, entryId, memberId));
}

export async function changeViewing(
  env: Env,
  memberId: string,
  entryId: string,
  body: Record<string, unknown>,
  now: number,
) {
  await requireOwnEntry(env.DB, entryId, memberId);
  await updateEntry(env.DB, entryId, memberId, viewing(body, now), now);
  return {};
}

export async function removeViewing(env: Env, memberId: string, entryId: string) {
  await requireOwnEntry(env.DB, entryId, memberId);
  await deleteEntry(env.DB, entryId, memberId);
  return {};
}
