// A card for each film a member rated and reviewed. Nothing is stored: the cards are read from the diary.
import { reviewedFilms } from './data/diary';
import { shown } from './tmdb';

// The less known the film, the rarer its card: the fewest TMDB votes of each rarity. Below the last one, very rare.
const rarities = [
  { from: 10_000, rarity: 'common' },
  { from: 2000, rarity: 'uncommon' },
  { from: 200, rarity: 'rare' },
] as const;

/** null: the number of votes is not known yet. */
export function rarityOf(votes: number | null) {
  if (votes === null) return null;
  return rarities.find(({ from }) => votes >= from)?.rarity ?? 'very-rare';
}

/** The collection of a member. It never asks TMDB: the hourly task keeps the films. */
export async function cardsOf(db: D1Database, memberId: string) {
  const films = await reviewedFilms(db, memberId);
  return films.map((film) => ({ ...shown(film), rarity: rarityOf(film.voteCount) }));
}
