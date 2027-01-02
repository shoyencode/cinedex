/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { respond } from '../api';
import { deleteOldTests, joinWithInvitation } from '../data/accounts';
import type { Env } from '../env';
import { testDatabase } from '../test-db';
import { findGrant, registrationOptions } from './registration';
import { openSession } from './session';
import { hash } from './tokens';

const origin = 'https://example.test';
const now = Date.now();
const hour = 60 * 60 * 1000;
const mark = 'Zebulon';

/** A friend whose name, review and passkey all carry the mark, and a test account that joined by its invitation. */
async function setUp(friends = true, answer = respond) {
  const { d1, rows } = testDatabase();
  const env = {
    DB: d1,
    RP_ID: 'example.test',
    ORIGINS: origin,
    TMDB_FIXTURES: '1',
    TEST_ACCOUNTS: '1',
    OWNER_CODE: 'the real code of the owner',
  } as Env;
  const run = (sql: string) => d1.prepare(sql).run();
  await run(
    `INSERT INTO films (tmdb_id, title, original_title, release_date, genre_ids, fetched_at) VALUES (900001, 'Le Phare de papier', 'x', '1998-05-06', '[]', ${now})`,
  );
  if (friends) {
    await run(
      `INSERT INTO members (id, display_name, role, created_at) VALUES ('boss', '${mark} boss', 'owner', 0), ('friend', '${mark}', 'member', 0)`,
    );
    await run(
      `INSERT INTO passkeys (credential_id, member_id, public_key, counter, transports, created_at) VALUES ('${mark}-key', 'friend', 'k', 0, '', 0)`,
    );
    await run(
      "INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at) VALUES ('seen', 'friend', 900001, '2026-01-01', 8, 'app', 0)",
    );
    await run(`INSERT INTO reviews (entry_id, body, updated_at) VALUES ('seen', '${mark} was here', 0)`);
    await run(
      `INSERT INTO categories (id, member_id, name, name_key, created_at) VALUES ('taste', 'friend', '${mark} taste', '${mark.toLowerCase()} taste', 0)`,
    );
    await run("INSERT INTO category_scores (entry_id, category_id, score) VALUES ('seen', 'taste', 9)");
  }
  const link = await hash('link');
  await run(
    `INSERT INTO invitations (token_hash, kind, expires_at, test_until) VALUES ('${link}', 'join', 0, ${now + 2 * hour})`,
  );
  const passkey = { credentialId: 'robot-key', publicKey: 'k', counter: 0, transports: '' };
  expect(await joinWithInvitation(d1, { id: 'robot', name: 'Test 1', role: 'member' }, passkey, link, now)).toBe(true);
  const cookie = async (id: string) => (await openSession(d1, id, now)).split(';')[0] ?? '';
  const robot = await cookie('robot');
  const ask = (address: string, body: object = {}, as = robot, at = now) => {
    const [method = '', path = ''] = address.split(' ');
    const init = { method, headers: { origin, cookie: as }, ...(method === 'POST' && { body: JSON.stringify(body) }) };
    return answer(new Request(`${origin}/api/${path}`, init), env, at);
  };
  return { env, rows, ask, cookie };
}

/** Every address of worker/api.ts, with the friend's own ids where an id goes. */
const addresses: Record<string, [string, object?]> = {
  'GET me': ['GET me'],
  'GET export': ['GET export'],
  'GET passkeys': ['GET passkeys'],
  'GET diary': ['GET diary'],
  'GET cards': ['GET cards'],
  'GET members': ['GET members'],
  'GET members :id': ['GET members/friend'],
  'POST friends :id': ['POST friends/friend'],
  'POST friends :id accept': ['POST friends/friend/accept'],
  'POST friends :id delete': ['POST friends/friend/delete'],
  'GET films :id': ['GET films/900001'],
  'GET films :id page': ['GET films/900001/page'],
  'GET films :id reviews': ['GET films/900001/reviews'],
  'GET entries :id': ['GET entries/seen'],
  'GET categories': ['GET categories'],
  'POST categories': ['POST categories', { name: `${mark} taste`, genres: null }],
  'POST categories import': ['POST categories/import', { categories: [{ name: `${mark} taste`, genres: null }] }],
  'POST categories :id': ['POST categories/taste', { name: 'taken', genres: null }],
  'POST categories :id delete': ['POST categories/taste/delete'],
  'GET popular': ['GET popular'],
  'POST search': ['POST search', { query: 'phare' }],
  'POST import': [
    'POST import',
    { rows: [{ name: 'Le Phare de papier', year: '1998', watchedOn: '2026-01-01', rating: '5', review: '' }] },
  ],
  'GET watchlist': ['GET watchlist'],
  'POST watchlist': ['POST watchlist', { rows: [{ name: 'Le Phare de papier', year: '1998' }] }],
  'POST watchlist :id delete': ['POST watchlist/900001/delete'],
  'POST entries': ['POST entries', { filmId: 900001, watchedOn: '2026-01-02', rating: null, review: '' }],
  'POST entries :id': ['POST entries/seen', { watchedOn: '2026-01-02', rating: null, review: 'taken' }],
  'POST entries :id delete': ['POST entries/seen/delete'],
  'POST entries :id heart': ['POST entries/seen/heart'],
  'POST entries :id unheart': ['POST entries/seen/unheart'],
};
/** Every address under /api/auth/. The last one ends the session. */
const signIn: Record<string, object> = {
  invitations: {},
  recoveries: { memberId: 'friend' },
  'account/delete': { memberId: 'friend' },
  'passkeys/options': {},
  passkeys: { response: {} },
  'passkeys/remove': { id: `${mark}-key` },
  'passkeys/remove-others': { id: `${mark}-key` },
  // Its own used invitation, then guessed links and owner codes.
  invitation: { invitation: 'link' },
  'register/options': { code: 'a guessed owner code', name: mark },
  register: { code: 'a guessed owner code', name: mark, response: {} },
  recovery: { token: 'guessed' },
  'recover/options': { token: 'guessed' },
  recover: { token: 'guessed', response: {} },
  'sign-in/options': {},
  'sign-in': { response: {} },
  'sign-out': {},
};
/** What a test account may do there. Everything else is refused. */
const allowed = ['passkeys/options', 'sign-in/options', 'sign-out'];

test('no address is missing from this file', () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const found = (code: string, pattern: RegExp) =>
    [...new Set([...code.matchAll(pattern)].map((name) => name[1]))].sort();
  expect(found(read('../api.ts'), /case '([^']+)'/g)).toEqual(Object.keys(addresses).sort());
  // Nothing is answered before that list, but these. An address recognised by a pattern would not be seen here.
  expect(found(read('../api.ts'), /'(\/api\/[^']*)'/g)).toEqual(['/api/auth/', '/api/health']);
  const routes = read('./routes.ts');
  const named = /(?:case|route [!=]==|\[|, |startsWith\()\s*'([a-z][a-z/-]*)'(?=:|\)|,|\]| )/g;
  const known = [...found(routes, named), ...found(read('./devices.ts'), /case '([^']+)'/g)];
  const ignored = ['origin', 'owner', 'owner-only', 'signed-out', 'body', 'too-large'];
  const addressesOfSignIn = [...new Set(known)].filter((name) => !ignored.includes(name as string)).sort();
  expect(addressesOfSignIn).toEqual(Object.keys(signIn).sort());
});

test('a test account gets the same answers whether there are friends or not', async () => {
  const answers = async (friends: boolean) => {
    vi.resetModules();
    const { respond: fresh } = await import('../api');
    const { ask } = await setUp(friends, fresh);
    const all: Record<string, string> = {};
    const calls = [
      ...Object.values(addresses),
      ['POST entries', { filmId: 900001, watchedOn: '2026-01-03', review: '', scores: { taste: '4' } }],
      ...Object.values(addresses).filter(([address]) => address.startsWith('GET')),
      ...Object.entries(signIn).map(([route, body]) => [`POST auth/${route}`, body]),
    ];
    for (const [address, body] of calls as [string, object?][]) {
      const response = await ask(address, body);
      // What is drawn at random or dated: ids, challenges.
      const text = (await response.text()).replace(/"(id|challenge|createdAt)":"[^"]*"/g, '"$1":""');
      all[`${Object.keys(all).length} ${address}`] = `${response.status} ${text}`;
    }
    return all;
  };
  expect(await answers(true)).toEqual(await answers(false));
});

test('a test account reads and changes nothing of anybody else, on every address', async () => {
  const { ask, rows, cookie } = await setUp();
  const ofFriend = () =>
    ['diary_entries', 'categories'].map((table) => rows(`SELECT * FROM ${table} WHERE member_id = 'friend'`));
  const before = ofFriend();
  for (const [address, body] of Object.values(addresses)) {
    const response = await ask(address, body);
    expect(response.status, address).toBeLessThan(500);
    expect(await response.text(), address).not.toContain(mark);
  }
  for (const [route, body] of Object.entries(signIn)) {
    const response = await ask(`POST auth/${route}`, body);
    expect(await response.text(), route).not.toContain(mark);
    expect(response.status, route).toBeLessThan(500);
    expect(response.status < 400, route).toBe(allowed.includes(route));
  }
  const again = await cookie('robot');
  expect((await ask('GET members/friend', {}, again)).status).toBe(404);
  expect((await (await ask('GET members', {}, again)).json()) as object).toEqual({
    members: [{ id: 'robot', name: 'Test 1' }],
  });
  expect(ofFriend()).toEqual(before);
  expect(rows('SELECT body FROM reviews')).toEqual([{ body: `${mark} was here` }]);
  expect(rows('SELECT score FROM category_scores')).toEqual([{ score: 9 }]);
  expect(rows('SELECT id, role FROM members ORDER BY id')).toEqual([
    { id: 'boss', role: 'owner' },
    { id: 'friend', role: 'member' },
    { id: 'robot', role: 'member' },
  ]);
});

test('the others do not see a test account', async () => {
  const { ask, cookie } = await setUp();
  const friend = await cookie('friend');
  expect(await (await ask('GET members', {}, friend)).text()).not.toContain('Test 1');
  expect((await ask('GET members/robot', {}, friend)).status).toBe(404);
  expect(await (await ask('GET members/boss', {}, friend)).text()).toContain(mark);
});

test('a test account stops at its time, then goes with all it wrote', async () => {
  const { env, ask, rows } = await setUp();
  const { id } = (await (await ask('POST categories', { name: 'mine', genres: null })).json()) as { id: string };
  const scores = { [id]: '4' };
  await ask('POST entries', { filmId: 900001, watchedOn: '2026-01-02', rating: null, review: 'mine', scores });
  expect(rows('SELECT id FROM diary_entries')).toHaveLength(2);
  expect(rows('SELECT score FROM category_scores')).toHaveLength(2);
  const copy = await (await ask('GET export')).text();
  expect(copy).toContain('mine');
  expect(copy).not.toContain(mark);
  expect((await ask('GET me', {}, undefined, now + 2 * hour)).status).toBe(401);
  // One that nobody used.
  const unused = `INSERT INTO invitations (token_hash, kind, expires_at, test_until) VALUES ('unused', 'join', 0, ${now + hour})`;
  await env.DB.prepare(unused).run();
  await deleteOldTests(env.DB, now + 2 * hour);
  expect(rows('SELECT id FROM members ORDER BY id')).toEqual([{ id: 'boss' }, { id: 'friend' }]);
  expect(rows('SELECT id FROM diary_entries')).toEqual([{ id: 'seen' }]);
  expect(rows('SELECT id FROM categories')).toEqual([{ id: 'taste' }]);
  expect(rows('SELECT score FROM category_scores')).toEqual([{ score: 9 }]);
  expect(rows('SELECT token_hash FROM invitations')).toEqual([]);
});

test('a test invitation does nothing where test accounts are off, and never says that a name exists', async () => {
  const { env } = await setUp();
  const add = `INSERT INTO invitations (token_hash, kind, expires_at, test_until) VALUES ('${await hash('two')}', 'join', 0, ${now + hour})`;
  await env.DB.prepare(add).run();
  expect(await findGrant(env, { invitation: 'two' }, now)).toMatchObject({ role: 'member', test: true });
  expect((await registrationOptions(env, { invitation: 'two', name: mark }, now)).user.name).toMatch(/^Test /);
  await expect(findGrant({ ...env, TEST_ACCOUNTS: undefined }, { invitation: 'two' }, now)).rejects.toMatchObject({
    code: 'invitation',
  });
});
