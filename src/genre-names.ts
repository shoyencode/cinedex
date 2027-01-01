export type Genre = { id: number; name: string };

/** The genres of a category in words. */
export function genreNames(genres: Genre[], ids: number[] | null) {
  if (!ids) return 'Tous les genres';
  return genres
    .filter((genre) => ids.includes(genre.id))
    .map((genre) => genre.name)
    .join(', ');
}
