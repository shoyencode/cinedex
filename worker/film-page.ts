// The page of a film: its ratings, the card it can earn, and what the members wrote about it.
import { Refused } from './auth/refused';
import { overallOf, rarityOf } from './cards';
import { friendsReviewIds, othersReviews, ownReviews, type Review, ratingsOf, reviewsOfEntries } from './data/reviews';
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

/**
 * The reviews of the other members that this one may see, from the one at `from` on: those of friends first, the
 * latest first in each part.
 */
export async function reviewsOf(env: Env, filmId: number, viewer: string, from: number) {
  if (!Number.isSafeInteger(from) || from < 0) throw new Refused(400, 'from');
  // One more than shown says whether others follow.
  const friends = await friendsReviewIds(env.DB, filmId, viewer);
  const shownIds = friends.slice(from, from + reviewsAtOnce + 1);
  const ofFriends = shownIds.length ? await reviewsOfEntries(env.DB, viewer, shownIds) : [];
  const first = ofFriends.map((review) => ({ ...review, friend: true }));
  const room = reviewsAtOnce + 1 - shownIds.length;
  const rest = room ? await othersReviews(env.DB, filmId, viewer, Math.max(0, from - friends.length), room) : [];
  const found = [...first, ...rest.map((review) => ({ ...review, friend: false }))];
  const reviews = found.slice(0, reviewsAtOnce).map((review) => ({ ...withStars(review), hearted: !!review.hearted }));
  return { reviews, more: found.length > reviewsAtOnce };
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
