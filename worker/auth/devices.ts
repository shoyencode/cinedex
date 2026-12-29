import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import type { Member } from '../data/accounts';
import { addPasskey, listPasskeys, removeOtherPasskeys, removePasskey } from '../data/devices';
import { answeredChallenge, newChallenge } from './challenge';
import type { AuthEnv } from './env';
import { newRecoveryToken } from './recovery';
import { Refused } from './refused';
import { passkeyOptions, verifyPasskey } from './registration';

/** What a signed-in member does with their passkeys, and the recovery links of the owner. `session` is theirs. */
export async function deviceRoute(
  env: AuthEnv,
  member: Member,
  session: string,
  route: string,
  body: Record<string, unknown>,
  now: number,
): Promise<object | null> {
  const id = typeof body.id === 'string' ? body.id : '';
  switch (route) {
    case 'passkeys/options': {
      const existing = (await listPasskeys(env.DB, member.id)).map((passkey) => ({ id: passkey.id }));
      return passkeyOptions(env, member, await newChallenge(env.DB, now, member.id), existing);
    }
    case 'passkeys': {
      const response = body.response as RegistrationResponseJSON;
      const challenge = await answeredChallenge(env.DB, response, now, member.id);
      await addPasskey(env.DB, member.id, await verifyPasskey(env, response, challenge), now);
      return {};
    }
    case 'passkeys/remove': {
      if (await removePasskey(env.DB, member.id, id, session)) return {};
      const own = (await listPasskeys(env.DB, member.id)).some((passkey) => passkey.id === id);
      throw own ? new Refused(409, 'last-passkey') : new Refused(404, 'passkey-unknown');
    }
    case 'passkeys/remove-others':
      if (await removeOtherPasskeys(env.DB, member.id, id, session)) return {};
      throw new Refused(404, 'passkey-unknown');
    case 'recoveries':
      if (member.role !== 'owner') throw new Refused(403, 'owner-only');
      return { token: await newRecoveryToken(env, body, member.id, now) };
    default:
      return null;
  }
}
