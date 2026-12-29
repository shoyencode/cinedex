import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { createRecoveryLink, recoveryMember, spendRecoveryLink } from '../data/devices';
import { answeredChallenge, newChallenge } from './challenge';
import type { AuthEnv } from './env';
import { Refused } from './refused';
import { passkeyOptions, verifyPasskey } from './registration';
import { hash, newToken } from './tokens';

export const recoveryLife = 7 * 24 * 60 * 60 * 1000;

/** The caller checks that the owner asks. The owner's own account is recovered with a new OWNER_CODE instead. */
export async function newRecoveryToken(env: AuthEnv, body: Record<string, unknown>, ownerId: string, now: number) {
  const token = newToken();
  const memberId = typeof body.memberId === 'string' ? body.memberId : '';
  if (!(await createRecoveryLink(env.DB, await hash(token), memberId, ownerId, now + recoveryLife))) {
    throw new Refused(404, 'member-unknown');
  }
  return token;
}

export async function openRecovery(env: AuthEnv, body: Record<string, unknown>, now: number) {
  const tokenHash = typeof body.token === 'string' && body.token ? await hash(body.token) : '';
  const member = tokenHash ? await recoveryMember(env.DB, tokenHash, now) : null;
  if (!member) throw new Refused(410, 'recovery');
  return { member, tokenHash };
}

export async function recoveryOptions(env: AuthEnv, body: Record<string, unknown>, now: number) {
  const { member } = await openRecovery(env, body, now);
  return passkeyOptions(env, member, await newChallenge(env.DB, now, member.id));
}

/** Returns the id of the member, who now has one more passkey and no session. */
export async function recover(env: AuthEnv, body: Record<string, unknown>, now: number) {
  const { member, tokenHash } = await openRecovery(env, body, now);
  const response = body.response as RegistrationResponseJSON;
  const challenge = await answeredChallenge(env.DB, response, now, member.id);
  const passkey = await verifyPasskey(env, response, challenge);
  if (!(await spendRecoveryLink(env.DB, member.id, passkey, tokenHash, now))) throw new Refused(410, 'recovery');
  return member.id;
}
