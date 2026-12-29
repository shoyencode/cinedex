// A member's rating categories, and what a viewing is scored on.
import { requireOwnCategory } from './auth/access';
import { Refused } from './auth/refused';
import {
  type Category,
  categoriesOf,
  createCategory,
  retireCategory,
  type Score,
  updateCategory,
} from './data/categories';
import { genres } from './genres';

const nameLength = 40;

const ids = (json: string | null): number[] | null => (json === null ? null : JSON.parse(json));

/** A category for some genres applies to a film that has at least one of them. */
export function applies(category: Category, filmGenres: number[]) {
  return ids(category.genreIds)?.some((id) => filmGenres.includes(id)) ?? true;
}

function fields(body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.normalize('NFC').trim() : '';
  // A name made of invisible characters only would show as an empty row.
  if (!/[^\p{C}\p{Z}\p{M}]/u.test(name) || name.length > nameLength) throw new Refused(400, 'category-name');
  const chosen = body.genres;
  const known = (id: unknown) => genres.some((genre) => genre.id === id);
  if (chosen !== null && !(Array.isArray(chosen) && chosen.length > 0 && chosen.every(known))) {
    throw new Refused(400, 'category-genres');
  }
  return { name, key: name.toLocaleLowerCase('fr'), genreIds: chosen && JSON.stringify([...new Set(chosen)]) };
}

/** The database holds the unique names, so that two requests at once cannot both pass. */
async function unique(write: Promise<void>) {
  try {
    await write;
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE')) throw new Refused(409, 'category-exists');
    throw error;
  }
}

export async function myCategories(db: D1Database, memberId: string) {
  const current = (await categoriesOf(db, memberId)).filter((category) => category.deletedAt === null);
  return { categories: current.map(({ id, name, genreIds }) => ({ id, name, genres: ids(genreIds) })), genres };
}

export async function addCategory(db: D1Database, memberId: string, body: Record<string, unknown>, now: number) {
  const id = crypto.randomUUID();
  await unique(createCategory(db, id, memberId, fields(body), now));
  return { id };
}

export async function changeCategory(db: D1Database, memberId: string, id: string, body: Record<string, unknown>) {
  await requireOwnCategory(db, id, memberId);
  await unique(updateCategory(db, id, memberId, fields(body)));
  return {};
}

export async function removeCategory(db: D1Database, memberId: string, id: string, now: number) {
  await requireOwnCategory(db, id, memberId);
  await retireCategory(db, id, memberId, now);
  return {};
}

/** What the form of a viewing shows: the categories that apply to the film, and those already scored there. */
export async function formCategories(db: D1Database, memberId: string, filmGenres: number[], scores: Score[]) {
  return (await categoriesOf(db, memberId)).flatMap((category) => {
    const scored = scores.find((score) => score.categoryId === category.id);
    if (!scored && (category.deletedAt !== null || !applies(category, filmGenres))) return [];
    const { id, name, deletedAt } = category;
    return [{ id, name, deleted: deletedAt !== null, score: scored ? scored.score / 2 : null }];
  });
}
