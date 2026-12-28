import { Refused } from './refused';
import { currentSession } from './session';

/** The signed-in member who sends the request, or a refusal. `headers` renews their cookie when it is due. */
export async function requireMember(db: D1Database, request: Request, now: number) {
  const session = await currentSession(db, request, now);
  if (!session) throw new Refused(401, 'signed-out');
  const headers: Record<string, string> = session.renewed ? { 'set-cookie': session.renewed } : {};
  return { member: session.member, headers };
}
