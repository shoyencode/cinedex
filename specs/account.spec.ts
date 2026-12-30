import { createHash } from 'node:crypto';
import type { Page, Response } from '@playwright/test';
import {
  deleteAccount,
  deleteButton,
  download,
  exportButton,
  openAccount,
  openMyData,
  otherPerson,
  values,
} from './account';
import { devicesOf, enrol, expectSignedOut, interceptWrite, replay, signIn } from './devices';
import { entries, lighthouse, logViewing, midnight } from './films';
import { createInvitation, ownerInvitationLink } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, cutData, expect, test } from './support';

type Server = Awaited<ReturnType<typeof privateServer>>;

/** Everything the database holds about a member. */
async function held(server: Server, name: string) {
  const [member] = await server.rows('SELECT * FROM members WHERE display_name = ?', name);
  const id = String(member?.id ?? '');
  const of = (sql: string) => server.rows(sql, id);
  return {
    member,
    passkeys: await of('SELECT * FROM passkeys WHERE member_id = ? ORDER BY credential_id'),
    sessions: await of('SELECT * FROM sessions WHERE member_id = ? ORDER BY token_hash'),
    entries: await of('SELECT * FROM diary_entries WHERE member_id = ? ORDER BY id'),
    reviews: await of(
      'SELECT r.* FROM reviews r JOIN diary_entries e ON e.id = r.entry_id WHERE e.member_id = ? ORDER BY r.entry_id',
    ),
  };
}

/** How many rows are left that belonged to this member, found by their keys and not through the member. */
async function left(server: Server, before: Awaited<ReturnType<typeof held>>) {
  const count = async (table: string, key: string, rows: Record<string, unknown>[]) => {
    let found = 0;
    for (const row of rows) {
      found += (await server.rows(`SELECT 1 FROM ${table} WHERE ${key} = ?`, String(row[key]))).length;
    }
    return found;
  };
  return {
    members: await count('members', 'id', before.member ? [before.member] : []),
    passkeys: await count('passkeys', 'credential_id', before.passkeys),
    sessions: await count('sessions', 'token_hash', before.sessions),
    entries: await count('diary_entries', 'id', before.entries),
    reviews: await count('reviews', 'entry_id', before.reviews),
  };
}

const nothing = { members: 0, passkeys: 0, sessions: 0, entries: 0, reviews: 0 };

/** A member with two viewings and their reviews. */
async function memberWithDiary(page: Page, words: string) {
  const member = await enrol(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '4.5', review: `${words} on the lighthouse` });
  await logViewing(page, midnight, { date: '2026-02-03', rating: '1.5', review: `${words} at midnight` });
  return member;
}

const credentialOf = async (member: Awaited<ReturnType<typeof enrol>>) =>
  Buffer.from((await member.devices.passkeys())[0]?.credentialId ?? '', 'base64').toString('base64url');

test("A member downloads one JSON file with their profile, passkeys, diary and reviews, and nobody else's", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const other = await otherPerson(browser);
  const stranger = await memberWithDiary(other, 'Stranger words');
  const member = await memberWithDiary(page, 'My words');

  const responses: Response[] = [];
  page.on('response', (response) => responses.push(response));
  await openMyData(page);
  const file = await download(page);

  expect(file.name).toMatch(/\.json$/);
  const all = values(file.data);
  for (const mine of [member.name, lighthouse, midnight, 4.5, 1.5, await credentialOf(member)])
    expect(all).toContain(mine);
  for (const mine of ['My words on the lighthouse', 'My words at midnight']) expect(all).toContain(mine);
  for (const day of ['2026-03-12', '2026-02-03']) expect(file.text).toContain(day);

  // Nothing of the other member, and nothing that would let somebody sign in.
  for (const theirs of [stranger.name, 'Stranger words', await credentialOf(stranger)]) {
    expect(file.text).not.toContain(theirs);
  }
  const [device] = await member.devices.passkeys();
  const session = (await page.context().cookies()).find((cookie) => cookie.name === '__Host-session')?.value ?? '';
  expect(session, 'the session of the member').not.toBe('');
  const hashed = createHash('sha256').update(session).digest('base64url');
  for (const secret of [device?.privateKey ?? '', session, hashed]) expect(file.text).not.toContain(secret);

  // The requests that gave the member their data give a visitor nothing. Only the export holds the passkey: it
  // must be among them, so the page fetches it rather than leaving it to a plain link, whose body is not seen here.
  const anonymous = await playwright.request.newContext({ baseURL });
  const mine = ['My words', await credentialOf(member)];
  const carried = new Set<string>();
  for (const response of responses) {
    const body = await response.text().catch(() => '');
    const found = mine.filter((data) => body.includes(data));
    if (!found.length) continue;
    for (const data of found) carried.add(data);
    const request = response.request();
    const refused = await anonymous.fetch(request.url(), {
      method: request.method(),
      data: request.postData() ?? undefined,
      headers: { 'content-type': 'application/json', origin: baseURL ?? '' },
    });
    expect([401, 403], `status of ${request.url()}`).toContain(refused.status());
    const answer = await refused.text();
    for (const data of mine) expect(answer).not.toContain(data);
  }
  expect([...carried].sort(), 'data seen in the requests').toEqual([...mine].sort());
  await anonymous.dispose();
  await other.context().close();
});

test('A download that fails says so and what to do', async ({ page }) => {
  await enrol(page);
  await openMyData(page);
  await cutData(page);
  await exportButton(page).click();
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes données');
});

test('An account is deleted only after a clear confirmation', async ({ page }) => {
  await enrol(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3' });
  await openMyData(page);

  const asked: string[] = [];
  page.once('dialog', (dialog) => {
    asked.push(dialog.message());
    dialog.dismiss().catch(() => {});
  });
  await deleteButton(page).click();
  await expect.poll(() => asked.length, 'confirmations asked').toBe(1);
  // It says what goes and that it cannot be undone.
  expect(asked[0]).toMatch(/compte/i);
  expect(asked[0]).toMatch(/définiti|irréversible|impossible d'annuler/i);

  await page.goto('/diary');
  await expect(entries(page)).toHaveCount(1);
  await openMyData(page);
  await deleteAccount(page);
  await page.goto('/diary');
  await expectSignedOut(page);
});

test('Deleting an account removes the member, their passkeys, sessions, diary and reviews at once', async ({
  page,
  browser,
}) => {
  const server = await privateServer();
  await server.serve(page.context());
  const member = await memberWithDiary(page, 'Leaving words');
  const friend = await otherPerson(browser, server);
  await enrol(friend);
  // A second session of the same member, on a computer.
  const computer = await otherPerson(browser, server);
  const computerDevices = await devicesOf(computer);
  await computerDevices.plugWith(await member.devices.passkeys());
  await computer.goto('/');
  await signIn(computer);
  await expect(computer.getByRole('heading', { level: 1 })).toHaveText('Mon journal');

  await friend.goto('/members');
  await friend.getByRole('link', { name: member.name }).click();
  await expect(entries(friend)).toHaveCount(2);
  const profile = friend.url();

  const before = await held(server, member.name);
  expect([before.passkeys.length, before.sessions.length, before.entries.length, before.reviews.length]).toEqual([
    1, 2, 2, 2,
  ]);
  await openMyData(page);
  await deleteAccount(page);

  expect(await left(server, before)).toEqual(nothing);
  await computer.goto('/diary');
  await expectSignedOut(computer);
  await signIn(page);
  await expect(page.getByRole('alert')).toContainText("n'a pas été acceptée");
  await expectSignedOut(page);

  // The other members no longer see them.
  await friend.goto(profile);
  await expect(friend.getByRole('alert')).toContainText("Ce membre n'existe pas");
  await expect(friend.getByText('Leaving words', { exact: false })).toHaveCount(0);
  await friend.goto('/members');
  await expect(friend.getByRole('listitem').first()).toBeVisible();
  await expect(friend.getByRole('link', { name: member.name })).toHaveCount(0);
  await friend.context().close();
  await computer.context().close();
});

test("Deleting an account keeps the films, and changes nothing of anyone else's", async ({ page, browser }) => {
  const server = await privateServer();
  await server.serve(page.context());
  const member = await memberWithDiary(page, 'Leaving words');
  const friend = await otherPerson(browser, server);
  const stays = await memberWithDiary(friend, 'Staying words');

  const films = await server.rows('SELECT * FROM films ORDER BY tmdb_id');
  expect(films).toHaveLength(2);
  const theirs = await held(server, stays.name);

  await openMyData(page);
  await deleteAccount(page);

  expect((await held(server, member.name)).member).toBeUndefined();
  expect(await server.rows('SELECT * FROM films ORDER BY tmdb_id')).toEqual(films);
  expect(await held(server, stays.name)).toEqual(theirs);
  await friend.goto('/diary');
  await expect(entries(friend)).toContainText([lighthouse, midnight]);
  await friend.context().close();
});

test('A member can delete only their own account', async ({ page, browser }) => {
  const server = await privateServer();
  await server.serve(page.context());
  const member = await memberWithDiary(page, 'My words');
  const intruder = await otherPerson(browser, server);
  await enrol(intruder);
  const before = await held(server, member.name);

  // The other member sends the very request by which this member would delete their account.
  await openMyData(page);
  const deletion = await interceptWrite(page, async () => {
    page.once('dialog', (dialog) => dialog.accept().catch(() => {}));
    await deleteButton(page).click();
  });
  await replay(intruder, deletion);
  expect(await held(server, member.name)).toEqual(before);

  // Sent by its author it does delete: what happened above was not an accident.
  await page.goto('/diary');
  expect(await replay(page, deletion)).toBeLessThan(300);
  expect(await left(server, before)).toEqual(nothing);
  await intruder.context().close();
});

test('The owner cannot delete their account while other members remain, and is told why', async ({ page, browser }) => {
  const server = await privateServer();
  await server.serve(page.context());
  const owner = await enrol(page, ownerInvitationLink);
  await openMyData(page);
  await expect(deleteButton(page)).toBeVisible();

  // Somebody joins while the page stays open: the server refuses, and the page says why.
  const friend = await otherPerson(browser, server);
  await enrol(friend);
  page.once('dialog', (dialog) => dialog.accept().catch(() => {}));
  await deleteButton(page).click();
  await expect(page.getByRole('alert')).toContainText(/d'autres membres/i);
  expect((await held(server, owner.name)).passkeys).toHaveLength(1);

  // A page opened now says so instead of offering it.
  await page.reload();
  await expect(page.getByText(/tant qu'il reste d'autres membres/i)).toBeVisible();
  await expect(deleteButton(page)).toHaveCount(0);
  await checkAccessibility(page);

  // Once the other member has left, the owner can.
  await openMyData(friend);
  await deleteAccount(friend);
  await page.reload();
  await deleteAccount(page);
  expect((await held(server, owner.name)).member).toBeUndefined();
  await friend.context().close();
});

test('The invitation links of a deleted account no longer work', async ({ page, browser }) => {
  const server = await privateServer();
  await server.serve(page.context());
  await enrol(page, ownerInvitationLink);
  const link = await createInvitation(page);
  await openMyData(page);
  await deleteAccount(page);

  const visitor = await otherPerson(browser, server);
  await visitor.goto(link);
  await expect(visitor.getByRole('alert')).toContainText("Ce lien n'est plus valable");
  await visitor.context().close();
});

test('The privacy page says that backups keep deleted data for 7 days', async ({ page }) => {
  await enrol(page);
  await openAccount(page);
  await page.getByRole('link', { name: 'Confidentialité' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confidentialité');
  const text = page.getByRole('main');
  await expect(text).toContainText(/sauvegarde/i);
  await expect(text).toContainText(/supprim/i);
  await expect(text).toContainText(/7 jours/);
});

test('Logs never contain names, reviews or tokens', async ({ page }) => {
  const server = await privateServer();
  await server.serve(page.context());
  const member = await memberWithDiary(page, 'Logged words');
  const session = (await page.context().cookies()).find((cookie) => cookie.name === '__Host-session')?.value ?? '';
  await openMyData(page);
  await download(page);
  // Then the server fails in the middle of both, which is when it prints something.
  await server.rows('DROP TABLE reviews');
  await exportButton(page).click();
  await expect(page.getByRole('alert')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept().catch(() => {}));
  // Read once the deletion has been answered too, whether it succeeded or not.
  const answered = page.waitForResponse((response) => response.request().method() !== 'GET');
  await deleteButton(page).click();
  await answered;

  await expect.poll(server.logs, 'what the server printed').toContain('no such table');
  for (const secret of [member.name, 'Logged words', session]) expect(server.logs()).not.toContain(secret);
});

test('The data and privacy pages are accessible', async ({ page }) => {
  await enrol(page);
  await openMyData(page);
  await expect(deleteButton(page)).toBeVisible();
  await checkAccessibility(page);
  await page.goto('/diary');
  await openAccount(page);
  await page.getByRole('link', { name: 'Confidentialité' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confidentialité');
  await checkAccessibility(page);
});
