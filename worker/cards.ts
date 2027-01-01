// A card for each film a member rated and reviewed. Nothing is stored: the cards are read from the diary.
import { type ReviewedFilm, reviewedFilms } from './data/diary';
import { shown } from './tmdb';

// The higher the average of a film, out of 10, the rarer its card: the lowest average of each rarity above "common".
const rarities = [
  { from: 8, rarity: 'very-rare' },
  { from: 7.2, rarity: 'rare' },
  { from: 6.5, rarity: 'uncommon' },
] as const;
/** With fewer TMDB votes, its average says too little. */
const votesNeeded = 50;
/** Once this many members have rated a film, their average is used alone instead of TMDB's. */
const ratersNeeded = 20;

type Averages = Pick<ReviewedFilm, 'voteCount' | 'voteAverage' | 'raters' | 'ratersAverage'>;

/** The overall rating of a film, out of 10. null: it is not known yet, or rests on too few votes. */
export function overallOf({ voteCount, voteAverage, raters, ratersAverage }: Averages) {
  if (raters >= ratersNeeded && ratersAverage !== null) return { average: ratersAverage, source: 'members' as const };
  if ((voteCount ?? 0) < votesNeeded || voteAverage === null) return null;
  return { average: voteAverage, source: 'tmdb' as const };
}

/** null without an overall rating. That rating is never rounded: 7.199 is below 7.2. */
export function rarityOf(averages: Averages) {
  const overall = overallOf(averages);
  return overall && (rarities.find(({ from }) => overall.average >= from)?.rarity ?? 'common');
}

/** The collection of a member. It never asks TMDB: the hourly task keeps the films. */
export async function cardsOf(db: D1Database, memberId: string) {
  const films = await reviewedFilms(db, memberId);
  return films.map((film) => ({ ...shown(film), rarity: rarityOf(film) }));
}
