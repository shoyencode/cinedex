// Hearts on reviews. One row for each viewing and member; `?1` is the member who gives or looks, `?2` the viewing.

import { visible } from './members';
import { bothReviews, hasReview, heartedBy, heartsOf, readable } from './reviews';

// A review of another member that this one may read: their profile is seen, and the review is not closed to them.
const othersReview = `FROM diary_entries e ${bothReviews} WHERE e.id = ?2 AND e.member_id <> ?1
  AND EXISTS (SELECT 1 FROM members WHERE id = e.member_id AND ${visible}) AND ${hasReview} AND ${readable}`;

export async function isOthersReview(db: D1Database, entryId: string, memberId: string) {
  return (await db.prepare(`SELECT 1 ${othersReview}`).bind(memberId, entryId).first()) !== null;
}

/** The right is checked in the same statement: a review emptied or closed meanwhile gets no heart. */
export async function giveHeart(db: D1Database, entryId: string, memberId: string, now: number) {
  const sql = `INSERT INTO hearts (entry_id, member_id, created_at) SELECT e.id, ?1, ?3 ${othersReview}
    ON CONFLICT (entry_id, member_id) DO NOTHING`;
  await db.prepare(sql).bind(memberId, entryId, now).run();
}

export async function takeHeart(db: D1Database, entryId: string, memberId: string) {
  await db.prepare('DELETE FROM hearts WHERE entry_id = ? AND member_id = ?').bind(entryId, memberId).run();
}

export async function heartsOn(db: D1Database, entryId: string, memberId: string) {
  const sql = `SELECT ${heartsOf} AS hearts, ${heartedBy} AS hearted ${othersReview}`;
  return db.prepare(sql).bind(memberId, entryId).first<{ hearts: number; hearted: number }>();
}
