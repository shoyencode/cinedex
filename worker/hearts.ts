import { requireOthersReview } from './auth/access';
import { Refused } from './auth/refused';
import { giveHeart, heartsOn, takeHeart } from './data/hearts';
import type { Env } from './env';

/** Adds or removes the heart of this member. Each can be sent again: one heart at most, or none. */
export async function setHeart(env: Env, memberId: string, entryId: string, given: boolean, now: number) {
  await requireOthersReview(env.DB, entryId, memberId);
  if (given) await giveHeart(env.DB, entryId, memberId, now);
  else await takeHeart(env.DB, entryId, memberId);
  const after = await heartsOn(env.DB, entryId, memberId);
  // Emptied or closed in between: as for any review that cannot be read.
  if (!after) throw new Refused(404, 'entry-unknown');
  return { hearts: after.hearts, hearted: !!after.hearted };
}
