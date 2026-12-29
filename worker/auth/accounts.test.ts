import { expect, test } from 'vitest';
import { respond } from '../api';
import { createInvitation, createOwner, joinWithInvitation, type Member } from '../data/accounts';
import { testDatabase } from '../test-db';
import type { AuthEnv } from './env';
import { findGrant } from './registration';
import { invitationLife } from './routes';
import { currentSession, openSession, sessionLife } from './session';
import { hash } from './tokens';

const origin = 'https://example.test';
const code = 'a-long-invented-owner-code';
const now = 1_000_000;
const day = 24 * 60 * 60 * 1000;

function setUp(settings: Partial<AuthEnv> = {}) {
  const { d1, rows } = testDatabase();
  const env: AuthEnv = { DB: d1, RP_ID: 'example.test', ORIGINS: origin, OWNER_CODE: code, ...settings };
  return { env, rows };
}

const person = (id: string, role: Member['role'] = 'member'): Member => ({ id, name: id, role });
const passkey = (id: string) => ({ credentialId: id, publicKey: 'key', counter: 0, transports: '' });

function post(env: AuthEnv, path: string, body: unknown, headers: Record<string, string> = { origin }) {
  return respond(new Request(origin + path, { method: 'POST', body: JSON.stringify(body), headers }), env, now);
}

test('the owner code creates the first account once', async () => {
  const { env, rows } = setUp();
  const grant = await findGrant(env, { code }, now);
  expect(grant.role).toBe('owner');
  expect(await createOwner(env.DB, person('owner', 'owner'), passkey('1'), grant.hash, now)).toBe(true);
  // A second attempt that passed the first check at the same moment writes nothing.
  expect(await createOwner(env.DB, person('other', 'owner'), passkey('2'), grant.hash, now)).toBe(false);
  await expect(findGrant(env, { code }, now)).rejects.toMatchObject({ code: 'setup-done' });
  expect(rows('SELECT id FROM members')).toEqual([{ id: 'owner' }]);
  expect(JSON.stringify(rows('SELECT * FROM invitations'))).not.toContain(code);
});

test('a used owner code stays used after the account is gone', async () => {
  const { env } = setUp();
  const grant = await findGrant(env, { code }, now);
  await createOwner(env.DB, person('owner', 'owner'), passkey('1'), grant.hash, now);
  await env.DB.prepare('DELETE FROM members').run();
  await expect(findGrant(env, { code }, now)).rejects.toMatchObject({ code: 'setup-done' });
});

test('setup refuses a wrong code, and every code when the secret is missing or short', async () => {
  await expect(findGrant(setUp().env, { code: `${code}x` }, now)).rejects.toMatchObject({ code: 'code' });
  for (const secret of [undefined, '', 'too-short']) {
    const { env } = setUp({ OWNER_CODE: secret });
    await expect(findGrant(env, { code: secret ?? '' }, now)).rejects.toMatchObject({ code: 'not-configured' });
  }
});

test('an invitation expires after 7 days', async () => {
  const { env } = setUp();
  await createOwner(env.DB, person('owner', 'owner'), passkey('1'), 'used', now);
  await createInvitation(env.DB, await hash('token'), 'owner', now + invitationLife);
  expect(invitationLife).toBe(7 * day);
  expect((await findGrant(env, { invitation: 'token' }, now + 7 * day - 1)).role).toBe('member');
  await expect(findGrant(env, { invitation: 'token' }, now + 7 * day)).rejects.toMatchObject({ code: 'invitation' });
  const late = await joinWithInvitation(env.DB, person('late'), passkey('2'), await hash('token'), now + 7 * day);
  expect(late).toBe(false);
});

test('an invitation serves one person, and a failed attempt does not waste it', async () => {
  const { env, rows } = setUp();
  await createOwner(env.DB, person('owner', 'owner'), passkey('1'), 'used', now);
  await createInvitation(env.DB, 'link', 'owner', now + day);
  // The name is taken: the whole transaction is undone.
  await expect(
    joinWithInvitation(env.DB, { ...person('a'), name: 'OWNER' }, passkey('2'), 'link', now),
  ).rejects.toThrow();
  expect(await joinWithInvitation(env.DB, person('a'), passkey('2'), 'link', now)).toBe(true);
  expect(await joinWithInvitation(env.DB, person('b'), passkey('3'), 'link', now)).toBe(false);
  expect(rows('SELECT id FROM members ORDER BY id')).toEqual([{ id: 'a' }, { id: 'owner' }]);
  expect(rows('SELECT credential_id FROM passkeys')).toHaveLength(2);
});

test('the dev invitations do nothing on a real host', async () => {
  const { env } = setUp({ DEV_INVITATION: 'dev-member' });
  await expect(findGrant(env, { invitation: 'dev-member' }, now)).rejects.toMatchObject({ code: 'invitation' });
});

test('a session lasts 90 days, is renewed on use and can be revoked', async () => {
  const { env, rows } = setUp();
  await createOwner(env.DB, person('owner', 'owner'), passkey('1'), 'used', now);
  const cookie = await openSession(env.DB, 'owner', now);
  expect(cookie).toMatch(/^__Host-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=7776000$/);
  const request = new Request(origin, { headers: { cookie: cookie.split(';')[0] ?? '' } });
  expect(JSON.stringify(rows('SELECT * FROM sessions'))).not.toContain(cookie.slice(15, 58));
  expect((await currentSession(env.DB, request, now))?.renewed).toBeUndefined();
  expect((await currentSession(env.DB, request, now + 89 * day))?.renewed).toBeDefined();
  // Renewed on day 89, it still works on day 178, then expires.
  expect(await currentSession(env.DB, request, now + 89 * day + sessionLife)).toBeNull();
  await env.DB.prepare('DELETE FROM sessions').run();
  expect(await currentSession(env.DB, request, now)).toBeNull();
});

test('writes are refused from another site, and invitations to anyone but the owner', async () => {
  const { env } = setUp();
  expect((await post(env, '/api/auth/sign-in/options', {}, { origin: 'https://evil.test' })).status).toBe(403);
  expect((await post(env, '/api/auth/sign-in/options', {}, {})).status).toBe(403);
  expect((await post(env, '/api/auth/invitations', {})).status).toBe(401);
  await createOwner(env.DB, person('owner', 'owner'), passkey('1'), 'used', now);
  await createInvitation(env.DB, 'link', 'owner', now + day);
  await joinWithInvitation(env.DB, person('friend'), passkey('2'), 'link', now);
  const cookie = (await openSession(env.DB, 'friend', now)).split(';')[0] ?? '';
  expect((await post(env, '/api/auth/invitations', {}, { origin, cookie })).status).toBe(403);
});

test('any request that renews a session sends the new cookie', async () => {
  const { env } = setUp();
  await createOwner(env.DB, person('owner', 'owner'), passkey('1'), 'used', now);
  const cookie = (await openSession(env.DB, 'owner', now - 2 * day)).split(';')[0] ?? '';
  const response = await post(env, '/api/auth/invitations', {}, { origin, cookie });
  expect(response.status).toBe(200);
  expect(response.headers.get('set-cookie')).toContain(cookie);
});

test('an account is only deleted by the page that shows it, and the owner leaves last', async () => {
  const { env, rows } = setUp();
  await createOwner(env.DB, person('owner', 'owner'), passkey('1'), 'used', now);
  await createInvitation(env.DB, 'link', 'owner', now + day);
  await joinWithInvitation(env.DB, person('friend'), passkey('2'), 'link', now);
  const cookie = async (id: string) => (await openSession(env.DB, id, now)).split(';')[0] ?? '';
  const remove = async (id: string, memberId: string) =>
    post(env, '/api/auth/account/delete', { memberId }, { origin, cookie: await cookie(id) });
  // Another tab has signed in the friend since the owner's page was opened.
  expect((await remove('friend', 'owner')).status).toBe(403);
  expect((await remove('owner', 'owner')).status).toBe(409);
  expect(rows('SELECT id FROM members')).toHaveLength(2);
  expect((await remove('friend', 'friend')).status).toBe(200);
  expect((await remove('owner', 'owner')).status).toBe(200);
  expect(rows('SELECT id FROM members')).toEqual([]);
});
