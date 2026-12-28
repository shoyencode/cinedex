import {
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { findPasskey, saveCounter } from '../data/accounts';
import { answeredChallenge, newChallenge } from './challenge';
import type { AuthEnv } from './env';
import { Refused } from './refused';

export async function signInOptions(env: AuthEnv, now: number) {
  const challenge = isoBase64URL.toBuffer(await newChallenge(env.DB, now));
  // No list of passkeys: the device offers its own, and nobody learns who is a member.
  return generateAuthenticationOptions({ rpID: env.RP_ID, userVerification: 'required', challenge });
}

/** Returns the id of the member whose passkey signed our challenge. */
export async function signIn(env: AuthEnv, body: Record<string, unknown>, now: number) {
  const response = body.response as AuthenticationResponseJSON;
  const challenge = await answeredChallenge(env.DB, response, now);
  const passkey = typeof response.id === 'string' ? await findPasskey(env.DB, response.id) : null;
  if (!passkey) throw new Refused(400, 'passkey');
  // A counter that stays at 0 is accepted by the library: synced passkeys do not count.
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: env.ORIGINS.split(' '),
    expectedRPID: env.RP_ID,
    credential: {
      id: passkey.credentialId,
      publicKey: isoBase64URL.toBuffer(passkey.publicKey),
      counter: passkey.counter,
      transports: passkey.transports.split(' ') as AuthenticatorTransport[],
    },
  }).catch(() => null);
  if (!result?.verified) throw new Refused(400, 'passkey');
  await saveCounter(env.DB, passkey.credentialId, result.authenticationInfo.newCounter);
  return passkey.memberId;
}
