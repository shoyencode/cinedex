import { Refused } from './auth/refused';
import { findMember, listMembers } from './data/members';
import { diaryOf } from './diary';
import type { Env } from './env';

/** The diary of a member, as every signed-in member may see it. The caller checks the session. */
export async function profile(env: Env, memberId: string, viewer: string, now: number) {
  const member = await findMember(env.DB, memberId, viewer);
  if (!member) throw new Refused(404, 'member-unknown');
  return { name: member.name, entries: await diaryOf(env, memberId, now) };
}

export async function members(env: Env, viewer: string) {
  return { members: await listMembers(env.DB, viewer) };
}
