import { isoBase64URL, isoCBOR } from '@simplewebauthn/server/helpers';
import { expect, test } from 'vitest';
import { respond } from '../api';
import { createMember } from '../data/accounts';
import { addPasskey, spendRecoveryLink } from '../data/devices';
import { testDatabase } from '../test-db';
import { answeredChallenge, newChallenge } from './challenge';
import type { AuthEnv } from './env';
import { openSession } from './session';
import { hash } from './tokens';

const origin = 'https://example.test';
const code = 'a-long-invented-owner-code';

const bytes = (text: string) => new TextEncoder().encode(text);
const base64 = isoBase64URL.fromBuffer;
const sha256 = async (data: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest('SHA-256', data));
const join = (...parts: ArrayLike<number>[]) => new Uint8Array(parts.flatMap((part) => Array.from(part)));

/** A passkey in software: what a phone would answer to our challenges. */
async function device() {
  const keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair;
  const point = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
  const id = crypto.getRandomValues(new Uint8Array(16));
  const clientData = (type: string, challenge: string) => bytes(JSON.stringify({ type, challenge, origin }));
  // Flags: the person is present (1) and verified (4); 64 says a new key follows. The counter stays at 0.
  const authData = async (flags: number, ...more: ArrayLike<number>[]) =>
    join(await sha256(bytes('example.test')), [flags, 0, 0, 0, 0], ...more);
  const answer = (response: object) => ({
    id: base64(id),
    rawId: base64(id),
    type: 'public-key',
    clientExtensionResults: {},
    response,
  });

  return {
    async create(challenge: string) {
      const key = isoCBOR.encode(
        new Map<number, number | Uint8Array>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, point.slice(1, 33)],
          [-3, point.slice(33)],
        ]),
      );
      const data = await authData(69, new Uint8Array(16), [0, id.length], id, key);
      const attestation = isoCBOR.encode(
        new Map<string, string | Uint8Array | Map<string, string>>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', data],
        ]),
      );
      return answer({
        clientDataJSON: base64(clientData('webauthn.create', challenge)),
        attestationObject: base64(attestation),
      });
    },
    async get(challenge: string) {
      const client = clientData('webauthn.get', challenge);
      const data = await authData(5);
      const signed = join(data, await sha256(client));
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, signed));
      // WebCrypto gives the two numbers side by side; passkeys send them as a DER sequence.
      const integer = (value: Uint8Array) => {
        let start = 0;
        while (value[start] === 0) start++;
        const digits = value.slice(start);
        const sized = (digits[0] ?? 0) > 127 ? join([0], digits) : digits;
        return join([2, sized.length], sized);
      };
      const pair = join(integer(raw.slice(0, 32)), integer(raw.slice(32)));
      return answer({
        clientDataJSON: base64(client),
        authenticatorData: base64(data),
        signature: base64(join([48, pair.length], pair)),
      });
    },
  };
}

test('the owner sets up, invites a friend once, signs out and signs in again', async () => {
  const { d1 } = testDatabase();
  const env: AuthEnv = { DB: d1, RP_ID: 'example.test', ORIGINS: origin, OWNER_CODE: code };
  async function call(path: string, body?: object, cookie = '') {
    const init = body ? { method: 'POST', body: JSON.stringify(body) } : {};
    const response = await respond(new Request(`${origin}${path}`, { ...init, headers: { origin, cookie } }), env);
    const data = (await response.json()) as { challenge: string; token: string; name: string; error?: string };
    return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
  }
  async function register(account: object) {
    const passkey = await device();
    const { data } = await call('/api/auth/register/options', account);
    const response = await passkey.create(data.challenge);
    return { passkey, ...(await call('/api/auth/register', { ...account, response })) };
  }

  // A compound emoji holds an invisible character: the answer says so, not that the name is too long.
  const emoji = await call('/api/auth/register/options', { code, name: 'Léa \u{1F3F3}\u{200D}\u{1F308}' });
  expect(emoji.data.error).toBe('name-characters');
  const long = await call('/api/auth/register/options', { code, name: 'a'.repeat(41) });
  expect(long.data.error).toBe('name');

  const owner = await register({ code, name: 'Owner' });
  expect((await call('/api/me', undefined, owner.cookie)).data).toMatchObject({ name: 'Owner', role: 'owner' });
  expect((await call('/api/auth/register/options', { code, name: 'Again' })).data.error).toBe('setup-done');

  const invitation = (await call('/api/auth/invitations', {}, owner.cookie)).data.token;
  const friend = await register({ invitation, name: 'Friend' });
  expect((await call('/api/me', undefined, friend.cookie)).data).toMatchObject({ name: 'Friend', role: 'member' });
  expect((await call('/api/auth/invitation', { invitation })).status).toBe(410);

  await call('/api/auth/sign-out', {}, friend.cookie);
  expect((await call('/api/me', undefined, friend.cookie)).status).toBe(401);
  const { challenge } = (await call('/api/auth/sign-in/options', {})).data;
  const response = await friend.passkey.get(challenge);
  const back = await call('/api/auth/sign-in', { response });
  expect((await call('/api/me', undefined, back.cookie)).data).toMatchObject({ name: 'Friend' });
  // The same answer cannot be sent a second time.
  expect((await call('/api/auth/sign-in', { response })).status).toBe(400);
});

// The acceptance test of a used link only looks at the page: here the requests are sent to the server directly.
test('the server refuses a second passkey from a used recovery link', async () => {
  const { d1, rows } = testDatabase();
  const env: AuthEnv = { DB: d1, RP_ID: 'example.test', ORIGINS: origin, OWNER_CODE: code };
  async function call(path: string, body: object, cookie = '') {
    const init = { method: 'POST', body: JSON.stringify(body), headers: { origin, cookie } };
    const response = await respond(new Request(`${origin}${path}`, init), env);
    const data = (await response.json()) as { challenge: string; token: string; error?: string };
    return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
  }
  async function join(account: object) {
    const passkey = await device();
    const { data } = await call('/api/auth/register/options', account);
    return call('/api/auth/register', { ...account, response: await passkey.create(data.challenge) });
  }

  const owner = await join({ code, name: 'Owner' });
  const invitation = (await call('/api/auth/invitations', {}, owner.cookie)).data.token;
  await join({ invitation, name: 'Friend' });
  const memberId = String(rows("SELECT id FROM members WHERE role = 'member'")[0]?.id);
  const { token } = (await call('/api/auth/recoveries', { memberId }, owner.cookie)).data;

  // Two challenges taken while the link is open: the second is still unanswered once the link is used.
  const first = (await call('/api/auth/recover/options', { token })).data.challenge;
  const second = (await call('/api/auth/recover/options', { token })).data.challenge;
  const used = await call('/api/auth/recover', { token, response: await (await device()).create(first) });
  expect(used.status).toBe(200);

  const again = await call('/api/auth/recover', { token, response: await (await device()).create(second) });
  expect(again.status).toBe(410);
  expect(again.cookie).toBe('');
  expect((await call('/api/auth/recover/options', { token })).status).toBe(410);
  expect(rows(`SELECT 1 FROM passkeys WHERE member_id = '${memberId}'`)).toHaveLength(2);
  // Both requests may also pass the first check at the same moment: the write itself refuses the second.
  const late = { credentialId: 'late', publicKey: 'key', counter: 0, transports: '' };
  const tokenHash = await hash(token);
  expect(await spendRecoveryLink(d1, memberId, late, tokenHash, Date.now())).toBe(false);
  expect(rows(`SELECT 1 FROM sessions WHERE member_id = '${memberId}'`)).toHaveLength(1);
});

test('a challenge to add a passkey serves only the member who asked for it', async () => {
  const { d1 } = testDatabase();
  const env: AuthEnv = { DB: d1, RP_ID: 'example.test', ORIGINS: origin };
  const now = Date.now();
  await createMember(
    d1,
    { id: 'a', name: 'A', role: 'member' },
    { credentialId: 'a', publicKey: 'k', counter: 0, transports: '' },
    now,
  );
  const challenge = await newChallenge(env.DB, now, 'a');
  const response = { response: { clientDataJSON: base64(bytes(JSON.stringify({ challenge }))) } };
  await expect(answeredChallenge(d1, response, now)).rejects.toMatchObject({ code: 'passkey' });
  await expect(answeredChallenge(d1, response, now, 'b')).rejects.toMatchObject({ code: 'passkey' });
  expect(await answeredChallenge(d1, response, now, 'a')).toBe(challenge);
});

test('removing the old passkeys after a recovery also ends the other sessions', async () => {
  const { d1, rows } = testDatabase();
  const env: AuthEnv = { DB: d1, RP_ID: 'example.test', ORIGINS: origin };
  const now = Date.now();
  const key = (credentialId: string) => ({ credentialId, publicKey: 'k', counter: 0, transports: '' });
  await createMember(d1, { id: 'a', name: 'A', role: 'member' }, key('old'), now);
  await addPasskey(d1, 'a', key('new'), now);
  const session = async () => (await openSession(d1, 'a', now)).split(';')[0] ?? '';
  const mine = await session();
  // Signed in with the lost phone after the recovery, before the old passkeys were removed.
  const theirs = await session();
  const request = (cookie: string) =>
    new Request(`${origin}/api/auth/passkeys/remove-others`, {
      method: 'POST',
      body: JSON.stringify({ id: 'new' }),
      headers: { origin, cookie },
    });

  expect((await respond(request(mine), env)).status).toBe(200);
  expect(rows('SELECT credential_id FROM passkeys')).toEqual([{ credential_id: 'new' }]);
  expect(rows('SELECT 1 FROM sessions')).toHaveLength(1);
  expect((await respond(request(theirs), env)).status).toBe(401);
});

test('removing the old passkeys is refused when the one to keep is not theirs', async () => {
  const { d1, rows } = testDatabase();
  const env: AuthEnv = { DB: d1, RP_ID: 'example.test', ORIGINS: origin };
  const now = Date.now();
  const key = (credentialId: string) => ({ credentialId, publicKey: 'k', counter: 0, transports: '' });
  await createMember(d1, { id: 'a', name: 'A', role: 'member' }, key('old'), now);
  const cookie = (await openSession(d1, 'a', now)).split(';')[0] ?? '';
  await openSession(d1, 'a', now);
  const remove = (id: string) =>
    respond(
      new Request(`${origin}/api/auth/passkeys/remove-others`, {
        method: 'POST',
        body: JSON.stringify({ id }),
        headers: { origin, cookie },
      }),
      env,
    );

  expect((await remove('removed-meanwhile')).status).toBe(404);
  expect(rows('SELECT 1 FROM passkeys')).toHaveLength(1);
  expect(rows('SELECT 1 FROM sessions')).toHaveLength(2);
  // With nothing else to remove, keeping one's own passkey still succeeds.
  expect((await remove('old')).status).toBe(200);
});

/** A member who has signed out, and what a stranger or their own device can send to the server. */
async function signInSetup() {
  const { d1, rows } = testDatabase();
  const env: AuthEnv = { DB: d1, RP_ID: 'example.test', ORIGINS: origin, OWNER_CODE: code };
  async function call(path: string, body: object, now = Date.now()) {
    const init = { method: 'POST', body: JSON.stringify(body), headers: { origin } };
    const response = await respond(new Request(`${origin}/api/auth/${path}`, init), env, now);
    const data = (await response.json()) as { challenge: string };
    return { status: response.status, challenge: data.challenge, cookie: response.headers.get('set-cookie') };
  }
  const passkey = await device();
  const account = { code, name: 'Owner' };
  const options = await call('register/options', account);
  await call('register', { ...account, response: await passkey.create(options.challenge) });
  const start = async (now = Date.now()) => (await call('sign-in/options', {}, now)).challenge;
  const answer = async (challenge: string, now = Date.now()) =>
    call('sign-in', { response: await passkey.get(challenge) }, now);
  // Rows inserted, changed or deleted since the database was opened.
  const writes = () => Number(rows('SELECT total_changes() AS n')[0]?.n);
  return { call, passkey, start, answer, writes, rows, d1 };
}

const minutes = 60 * 1000;

test('a sign-in challenge is stored only once a passkey has answered it', async () => {
  const { call, passkey, start, writes } = await signInSetup();
  const before = writes();

  const challenges = [];
  for (let i = 0; i < 20; i++) challenges.push(await start());
  expect(new Set(challenges).size).toBe(20);
  const challenge = challenges[0] ?? '';

  const stranger = await device();
  const real = await passkey.get(challenge);
  const forged = await stranger.get(challenge);
  const answers = [
    undefined,
    {},
    { response: { clientDataJSON: '!' } },
    await stranger.get(challenge), // a passkey that nobody registered
    { ...forged, id: real.id, rawId: real.id }, // the id of a member's passkey, signed by another
    await passkey.get('made-up'),
    await passkey.get(base64(crypto.getRandomValues(new Uint8Array(56)))),
    { ...real, id: 5 },
  ];
  for (const response of answers) expect((await call('sign-in', { response })).status).toBe(400);
  expect(writes()).toBe(before);
});

test('a sign-in challenge is refused once expired, altered or used for something else', async () => {
  const { call, passkey, start, answer, writes } = await signInSetup();
  const now = Date.now();
  const challenge = await start(now);
  const before = writes();

  expect((await answer(challenge, now + 5 * minutes)).status).toBe(400);
  // One bit changed in the random part, in the expiry, then in the signature.
  for (const at of [0, 20, 55]) {
    const bytes = isoBase64URL.toBuffer(challenge);
    bytes[at] = (bytes[at] ?? 0) ^ 1;
    expect((await answer(base64(bytes), now)).status).toBe(400);
  }
  // The same bytes, written differently.
  expect((await answer(`${challenge}=`, now)).status).toBe(400);
  // A sign-in challenge does not create a passkey.
  const joined = await call('register', { code, response: await passkey.create(challenge) });
  expect(joined.cookie).toBeNull();
  expect(joined.status).not.toBe(200);
  expect(writes()).toBe(before);

  expect((await answer(challenge, now + 4 * minutes)).status).toBe(200);
});

test('a challenge to create a passkey does not sign in', async () => {
  const { d1 } = testDatabase();
  const passkey = await device();
  await createMember(
    d1,
    { id: 'a', name: 'A', role: 'member' },
    { credentialId: 'a', publicKey: 'k', counter: 0, transports: '' },
    Date.now(),
  );
  const env: AuthEnv = { DB: d1, RP_ID: 'example.test', ORIGINS: origin };
  const response = await passkey.get(await newChallenge(d1, Date.now()));
  const init = { method: 'POST', body: JSON.stringify({ response }), headers: { origin } };
  expect((await respond(new Request(`${origin}/api/auth/sign-in`, init), env)).status).toBe(400);
});

test('a sign-in challenge serves once, even when two answers arrive together', async () => {
  const { call, passkey, start, rows } = await signInSetup();
  const response = await passkey.get(await start());
  const both = await Promise.all([call('sign-in', { response }), call('sign-in', { response })]);
  expect(both.map((result) => result.status).sort()).toEqual([200, 400]);
  expect((await call('sign-in', { response })).status).toBe(400);
  expect(rows('SELECT 1 FROM used_challenges')).toHaveLength(1);
});

test('used challenges are cleared at a later sign-in', async () => {
  const { call, start, answer, rows, writes } = await signInSetup();
  const now = Date.now();
  expect((await answer(await start(now), now)).status).toBe(200);
  const later = now + 11 * minutes;
  const before = writes();
  const challenge = await start(later);
  expect((await call('sign-in', { response: {} }, later)).status).toBe(400);
  expect(writes()).toBe(before);

  expect((await answer(challenge, later)).status).toBe(200);
  expect(rows('SELECT expires_at FROM used_challenges')).toEqual([{ expires_at: later + 5 * minutes }]);
});

test('each database draws its own key, and a missing one is drawn at the first sign-in', async () => {
  const key = (database: ReturnType<typeof testDatabase>) => database.rows('SELECT key FROM sign_in_key')[0]?.key;
  expect(key(testDatabase())).toMatch(/^[0-9A-F]{64}$/);
  expect(key(testDatabase())).not.toBe(key(testDatabase()));

  const { start, answer, rows, d1 } = await signInSetup();
  await d1.prepare('DELETE FROM sign_in_key').run();
  expect((await answer(await start())).status).toBe(200);
  expect(rows('SELECT 1 FROM sign_in_key')).toHaveLength(1);
});
