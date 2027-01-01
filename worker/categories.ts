// A member's rating categories, and what a viewing is scored on.
import { requireOwnCategory } from './auth/access';
import { Refused } from './auth/refused';
import { categoryKey, categoryName, isGenreChoice, sharedAtMost } from './category-rules';
import {
  type Category,
  categoriesOf,
  createCategories,
  createCategory,
  retireCategory,
  type Score,
  updateCategory,
} from './data/categories';
import { genres } from './genres';

const ids = (json: string | null): number[] | null => (json === null ? null : JSON.parse(json));

/** A category for some genres applies to a film that has at least one of them. */
export function applies(category: Category, filmGenres: number[]) {
  return ids(category.genreIds)?.some((id) => filmGenres.includes(id)) ?? true;
}

function fields(body: Record<string, unknown>) {
  const name = categoryName(body.name);
  if (name === null) throw new Refused(400, 'category-name');
  const chosen = body.genres;
  if (!isGenreChoice(chosen, genres)) throw new Refused(400, 'category-genres');
  return { name, key: categoryKey(name), genreIds: chosen && JSON.stringify([...new Set(chosen)]) };
}

/** Holds a name and genres, and nothing else: no score or owner comes in with a shared category. */
function onlyNameAndGenres(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  return Object.keys(value).sort().join() === 'genres,name';
}

/**
 * Adds the categories chosen from a share link, which anyone can have written: all of them follow the rules of a
 * typed one, or none is added. A name the member already uses is left as it is.
 */
export async function importCategories(db: D1Database, memberId: string, body: Record<string, unknown>, now: number) {
  const list = body.categories;
  if (!Array.isArray(list) || list.length === 0 || list.length > sharedAtMost || Object.keys(body).length > 1) {
    throw new Refused(400, 'shared-categories');
  }
  const added = list.map((one: unknown) => {
    if (!onlyNameAndGenres(one)) throw new Refused(400, 'shared-categories');
    return { id: crypto.randomUUID(), ...fields(one) };
  });
  if (new Set(added.map((one) => one.key)).size < added.length) throw new Refused(400, 'shared-categories');
  await createCategories(db, memberId, added, now);
  return {};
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
