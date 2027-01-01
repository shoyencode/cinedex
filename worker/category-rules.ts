// The rules of a category, typed by hand or received in a link. Used by the server and by the interface.

export const nameLength = 40;
/** How many categories one share link holds at most. */
export const sharedAtMost = 50;

/** The name as it is kept, or null when it is refused. */
export function categoryName(value: unknown) {
  const name = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  // A name made of invisible characters only would show as an empty row.
  return /[^\p{C}\p{Z}\p{M}]/u.test(name) && name.length <= nameLength ? name : null;
}

/** What makes two names the same one. */
export const categoryKey = (name: string) => name.toLocaleLowerCase('fr');

/** Null means all genres; otherwise at least one of the known ones. */
export function isGenreChoice(value: unknown, known: { id: number }[]): value is number[] | null {
  if (value === null) return true;
  return Array.isArray(value) && value.length > 0 && value.every((id) => known.some((genre) => genre.id === id));
}
