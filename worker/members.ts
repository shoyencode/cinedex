import { Refused } from './auth/refused';
import { acceptFriend, askFriend, removeFriend } from './data/friends';
import { findMember, listMembers } from './data/members';
import { diaryOf } from './diary';
import type { Env } from './env';

/** The diary of a member, as every signed-in member may see it. The caller checks the session. */
export async function profile(env: Env, memberId: string, viewer: string, now: number) {
  const member = await findMember(env.DB, memberId, viewer);
  if (!member) throw new Refused(404, 'member-unknown');
  return { name: member.name, entries: await diaryOf(env, memberId, viewer, now) };
}

export async function members(env: Env, viewer: string) {
  return { members: await listMembers(env.DB, viewer) };
}

/** Only a member that one sees can be asked: not oneself, and no test account either way. */
export async function ask(env: Env, viewer: string, memberId: string, now: number) {
  if (memberId === viewer || !(await findMember(env.DB, memberId, viewer))) throw new Refused(404, 'member-unknown');
  await askFriend(env.DB, viewer, memberId, now);
  return {};
}

export async function accept(env: Env, viewer: string, memberId: string, now: number) {
  await acceptFriend(env.DB, viewer, memberId, now);
  return {};
}

/** Ends, withdraws or refuses. The other member is not told. */
export async function remove(env: Env, viewer: string, memberId: string) {
  await removeFriend(env.DB, viewer, memberId);
  return {};
}
