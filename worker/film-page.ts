// The page of a film: its ratings, the card it can earn, and what the members wrote about it.
import { Refused } from './auth/refused';
import { overallOf, rarityOf } from './cards';
import { othersReviews, ownReviews, type Review, ratingsOf } from './data/reviews';
import type { Env } from './env';
import { knownFilm } from './films';
import { shown } from './tmdb';

/** How many reviews go in one answer. */
export const reviewsAtOnce = 20;

/** An average out of 10, in stars out of 5 with one decimal: the exact one stays here. */
const inStars = (average: number) => Math.round(average * 5) / 10;

const withStars = <T extends Pick<Review, 'rating'>>(review: T) => ({
  ...review,
  rating: review.rating === null ? null : review.rating / 2,
});

/** The reviews of the other members that this one may see, the latest first, from the one at `from` on. */
export async function reviewsOf(env: Env, filmId: number, viewer: string, from: number) {
  if (!Number.isSafeInteger(from) || from < 0) throw new Refused(400, 'from');
  // One more than shown says whether others follow.
  const found = await othersReviews(env.DB, filmId, viewer, from, reviewsAtOnce + 1);
  return { reviews: found.slice(0, reviewsAtOnce).map(withStars), more: found.length > reviewsAtOnce };
}

export async function filmPage(env: Env, filmId: number, viewer: string, now: number) {
  const film = await knownFilm(env, filmId, now);
  const [{ shared, ...ours }, own, others] = await Promise.all([
    ratingsOf(env.DB, filmId, viewer),
    ownReviews(env.DB, filmId, viewer),
    reviewsOf(env, filmId, viewer, 0),
  ]);
  // A test account learns nothing of what the members rated, but the rarity, as in its collection.
  const members = shared ? ours : { raters: 0, ratersAverage: null };
  const overall = overallOf({ ...film, ...members });
  return {
    film: shown(film),
    overall: overall && { stars: inStars(overall.average), source: overall.source },
    members: {
      raters: members.raters,
      stars: members.ratersAverage === null ? null : inStars(members.ratersAverage),
    },
    rarity: rarityOf({ ...film, ...ours }),
    owned: own.some((review) => review.rating !== null),
    own: own.map(withStars),
    ...others,
  };
}
