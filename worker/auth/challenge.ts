import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { saveChallenge, takeChallenge } from '../data/accounts';
import { Refused } from './refused';
import { hash, newToken } from './tokens';

const challengeLife = 5 * 60 * 1000;

export async function newChallenge(db: D1Database, now: number, memberId: string | null = null) {
  const challenge = newToken();
  await saveChallenge(db, await hash(challenge), now, now + challengeLife, memberId);
  return challenge;
}

/** The challenge a passkey answered, if we sent it recently and it was not answered before. */
export async function answeredChallenge(
  db: D1Database,
  response: { response?: { clientDataJSON?: string } } | undefined,
  now: number,
  memberId: string | null = null,
) {
  let challenge: unknown;
  try {
    challenge = JSON.parse(isoBase64URL.toUTF8String(response?.response?.clientDataJSON ?? '')).challenge;
  } catch {
    throw new Refused(400, 'passkey');
  }
  if (typeof challenge !== 'string' || !(await takeChallenge(db, await hash(challenge), now, memberId))) {
    throw new Refused(400, 'passkey');
  }
  return challenge;
}
