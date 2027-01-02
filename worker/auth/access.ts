import { findCategory } from '../data/categories';
import { findEntry } from '../data/diary';
import { Refused } from './refused';
import { currentSession } from './session';

/** The signed-in member who sends the request, or a refusal. `headers` renews their cookie when it is due. */
export async function requireMember(db: D1Database, request: Request, now: number) {
  const session = await currentSession(db, request, now);
  if (!session) throw new Refused(401, 'signed-out');
  const headers: Record<string, string> = session.renewed ? { 'set-cookie': session.renewed } : {};
  return { member: session.member, headers };
}

/**
 * A viewing that this member may change or delete: their own. Anyone else's is answered as if it did not exist.
 * The writes of worker/data/diary.ts name the member too.
 */
export async function requireOwnEntry(db: D1Database, entryId: string, memberId: string) {
  const entry = await findEntry(db, entryId, memberId);
  if (entry?.memberId !== memberId) throw new Refused(404, 'entry-unknown');
  return entry;
}

/** A category that this member may change or delete: their own, and not deleted yet. */
export async function requireOwnCategory(db: D1Database, categoryId: string, memberId: string) {
  if (!(await findCategory(db, categoryId, memberId))) throw new Refused(404, 'category-unknown');
}
