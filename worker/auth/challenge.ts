import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { findSignInKey, saveChallenge, saveSignInKey, spendChallenge, takeChallenge } from '../data/accounts';
import { Refused } from './refused';
import { hash, newToken } from './tokens';

const challengeLife = 5 * 60 * 1000;

/** Stored: to create an account or add a passkey, which already takes a valid link, code or session. */
export async function newChallenge(db: D1Database, now: number, memberId: string | null = null) {
  const challenge = newToken();
  await saveChallenge(db, await hash(challenge), now, now + challengeLife, memberId);
  return challenge;
}

/** The challenge written in what a passkey answered. */
function sentChallenge(response: { response?: { clientDataJSON?: string } } | undefined) {
  let challenge: unknown;
  try {
    challenge = JSON.parse(isoBase64URL.toUTF8String(response?.response?.clientDataJSON ?? '')).challenge;
  } catch {
    throw new Refused(400, 'passkey');
  }
  if (typeof challenge !== 'string') throw new Refused(400, 'passkey');
  return challenge;
}

/** The challenge a passkey answered, if we sent it recently and it was not answered before. */
export async function answeredChallenge(
  db: D1Database,
  response: { response?: { clientDataJSON?: string } } | undefined,
  now: number,
  memberId: string | null = null,
) {
  const challenge = sentChallenge(response);
  if (!(await takeChallenge(db, await hash(challenge), now, memberId))) throw new Refused(400, 'passkey');
  return challenge;
}

// A sign-in challenge is not stored: 16 random bytes, the time it expires (8 bytes) and the signature of both.
const signedPart = 24;
const challengeBytes = signedPart + 32;

async function signInKey(db: D1Database) {
  let stored = await findSignInKey(db);
  // Migration 0013 draws the key. It is drawn here only for a database that has its tables and not its row.
  if (!stored) {
    await saveSignInKey(db, newToken());
    stored = await findSignInKey(db);
  }
  if (!stored) throw new Error('No sign-in key');
  const key = new TextEncoder().encode(stored.key);
  return crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** The signature names its purpose: nothing else signed with this key would pass for a sign-in challenge. */
const signed = (data: Uint8Array) => new Uint8Array([...new TextEncoder().encode('sign-in:'), ...data]);

export async function newSignInChallenge(db: D1Database, now: number) {
  const data = crypto.getRandomValues(new Uint8Array(signedPart));
  new DataView(data.buffer).setFloat64(16, now + challengeLife);
  const signature = await crypto.subtle.sign('HMAC', await signInKey(db), signed(data));
  return new Uint8Array([...data, ...new Uint8Array(signature)]);
}

/** The sign-in challenge a passkey answered, if we made it and it has not expired. Writes nothing. */
export async function signInChallenge(
  db: D1Database,
  response: { response?: { clientDataJSON?: string } } | undefined,
  now: number,
) {
  const challenge = sentChallenge(response);
  const bytes = isoBase64URL.isBase64URL(challenge) ? isoBase64URL.toBuffer(challenge) : new Uint8Array();
  // Only the exact text we sent: another way to write the same bytes would count as another challenge.
  if (bytes.length !== challengeBytes || isoBase64URL.fromBuffer(bytes) !== challenge) {
    throw new Refused(400, 'passkey');
  }
  const data = bytes.slice(0, signedPart);
  const signature = bytes.slice(signedPart);
  const ours = await crypto.subtle.verify('HMAC', await signInKey(db), signature, signed(data));
  const expiresAt = new DataView(data.buffer).getFloat64(16);
  if (!ours || !(expiresAt > now)) throw new Refused(400, 'passkey');
  return { challenge, expiresAt };
}

/** Records a challenge that was answered correctly, and refuses it if it already was. */
export async function spendSignInChallenge(
  db: D1Database,
  { challenge, expiresAt }: { challenge: string; expiresAt: number },
  now: number,
) {
  // The clock is read again: `now` dates from the start of a request, which can be slow to arrive.
  const time = Math.max(now, Date.now());
  // Records are kept one life longer than needed, then cleared with the next one.
  if (expiresAt <= time || !(await spendChallenge(db, await hash(challenge), expiresAt, time - challengeLife))) {
    throw new Refused(400, 'passkey');
  }
}
