import { Refused } from './auth/refused';
import { findMember, listMembers } from './data/members';
import { diaryOf } from './diary';
import type { Env } from './env';

/** The diary of a member, as every signed-in member may see it. The caller checks the session. */
export async function profile(env: Env, memberId: string, now: number) {
  const member = await findMember(env.DB, memberId);
  if (!member) throw new Refused(404, 'member-unknown');
  return { name: member.name, entries: await diaryOf(env, memberId, now) };
}

export async function members(env: Env) {
  return { members: await listMembers(env.DB) };
}
