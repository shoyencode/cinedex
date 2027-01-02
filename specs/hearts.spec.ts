import { randomUUID } from 'node:crypto';
import type { Browser, Locator, Page, Request } from '@playwright/test';
import { deleteAccount, download, openMyData, otherPerson, values } from './account';
import { deleteViewing, entries, fillViewing, lighthouse, midnight, openNewViewing, toReview } from './films';
import { join } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, expect, test } from './support';

type Server = Awaited<ReturnType<typeof privateServer>>;
type Member = { page: Page; name: string };
type Viewing = { id: string; memberId: string; filmId: number };

/** A server of its own, and a way to add members to it, each in their own browser. The first one uses `page`. */
async function world(page: Page, browser: Browser) {
  const server = await privateServer();
  await server.serve(page.context());
  let first = true;
  async function member(): Promise<Member> {
    const own = first ? page : await otherPerson(browser, server);
    first = false;
    return { page: own, name: await join(own) };
  }
  return { server, member, author: await member() };
}

const audience = (page: Page, who: 'all' | 'friends') =>
  page.getByRole('radio', { name: who === 'all' ? /^Tous les membres/ : /^Mes amis/ });

type Written = { title?: string; date?: string; who?: 'all' | 'friends' };

/** Adds a viewing with a note, and a review unless the text is empty. Returns what the database holds of it. */
async function write(server: Server, author: Member, text: string, written: Written = {}): Promise<Viewing> {
  const { title = lighthouse, date = '2026-03-12', who = 'all' } = written;
  await openNewViewing(author.page, title);
  await fillViewing(author.page, { date, rating: '4.5', review: text });
  await audience(author.page, who).check();
  await author.page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toReview(author.page)).toBeVisible();
  const sql = `SELECT e.id, e.member_id AS memberId, e.film_id AS filmId FROM diary_entries e
    JOIN members m ON m.id = e.member_id WHERE m.display_name = ? ORDER BY e.rowid DESC LIMIT 1`;
  return (await server.rows(sql, author.name))[0] as Viewing;
}

/** Saves the form of a viewing again, with another audience or another text. */
async function change(page: Page, { id }: Viewing, to: { who?: 'all' | 'friends'; text?: string }) {
  await page.goto(`/entries/${id}`);
  await expect(page.getByLabel('Critique')).toBeVisible();
  if (to.who) await audience(page, to.who).check();
  if (to.text !== undefined) await page.getByLabel('Critique').fill(to.text);
  const saved = page.waitForResponse((response) => response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  expect((await saved).ok(), 'saved').toBe(true);
}

/** As « Membres » would leave two friends. */
async function befriend(server: Server, asking: Member, asked: Member) {
  const sql = `INSERT INTO friendships (low_id, high_id, asked_by, created_at, accepted_at)
    SELECT min(a.id, b.id), max(a.id, b.id), a.id, 1, 2 FROM members a, members b
    WHERE a.display_name = ? AND b.display_name = ?`;
  await server.rows(sql, asking.name, asked.name);
}

async function idOf(server: Server, { name }: Member) {
  const [row] = (await server.rows('SELECT id FROM members WHERE display_name = ?', name)) as { id: string }[];
  return row?.id ?? '';
}

/** The viewing with this text, on the profile of its author. */
async function onProfile(page: Page, { memberId }: Viewing, text: string) {
  await page.goto(`/members/${memberId}`);
  const item = entries(page).filter({ hasText: text });
  await expect(item).toBeVisible();
  return item;
}

/** The review with this text, on the page of its film. */
async function onFilm(page: Page, { filmId }: Viewing, text: string) {
  await page.goto(`/films/${filmId}`);
  const item = page.getByRole('main').getByRole('listitem').filter({ hasText: text });
  await expect(item).toBeVisible();
  return item;
}

/** The viewing with this text, in the diary of its author. */
async function inDiary(page: Page, text: string) {
  await page.goto('/diary');
  const item = entries(page).filter({ hasText: text });
  await expect(item).toBeVisible();
  return item;
}

const heartsIn = (item: Locator) => item.getByRole('button', { name: /cœurs?\b/ });

/** The heart button of a review that is already on the screen, or the test stops at once. */
async function heart(item: Locator) {
  const button = heartsIn(item);
  await expect(button).toBeVisible({ timeout: 1000 });
  return button;
}

const number = (count: number) => `${count} ${count > 1 ? 'cœurs' : 'cœur'}`;

/** What the button shows, and what it tells a screen reader: how many hearts, and whether one is the member's. */
async function says(button: Locator, count: number, given: boolean) {
  await expect(button).toContainText(number(count));
  await expect(button).toHaveAccessibleName(new RegExp(`(^|\\D)${number(count)}(?![a-z])`));
  await expect(button).toHaveAttribute('aria-pressed', String(given));
}

/** Presses a heart button and returns the request it sent, once the server has accepted it. */
async function press(button: Locator) {
  const page = button.page();
  const answered = page.waitForResponse(
    (response) => response.url().includes('/api/') && response.request().method() !== 'GET',
  );
  await button.click();
  const response = await answered;
  expect(response.ok(), 'the heart was saved').toBe(true);
  return response.request();
}

/**
 * Sends again, as the member of this page, what a heart button sent: the same request, with their own cookie. The id
 * of the viewing can be swapped for another one.
 */
async function replay(page: Page, sent: Request, swap?: { from: string; to: string }) {
  const change = (text: string) => (swap ? text.replaceAll(swap.from, swap.to) : text);
  const body = sent.postData();
  const request = {
    url: change(sent.url()),
    method: sent.method(),
    type: sent.headers()['content-type'] ?? null,
    body: body === null ? null : change(body),
  };
  return page.evaluate(async ({ url, method, type, body }) => {
    const response = await fetch(url, { method, body, headers: type ? { 'content-type': type } : {} });
    return { status: response.status, text: await response.text() };
  }, request);
}

/**
 * How many rows of the whole database hold both this viewing and this member who is not its author: their heart.
 * The table and its columns are free.
 */
async function held(server: Server, { id }: Viewing, memberId: string) {
  const sql = `SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '!_cf%' ESCAPE '!'`;
  let count = 0;
  for (const { name } of (await server.rows(sql)) as { name: string }[]) {
    const found = (await server.rows(`SELECT * FROM "${name}"`)).map((row) => values(row));
    count += found.filter((row) => row.includes(id) && row.includes(memberId)).length;
  }
  return count;
}

/** Whether the heart of the button is drawn filled, which is seen without colours. */
const filled = (button: Locator) =>
  button
    .locator('svg path')
    .first()
    .evaluate((path) => getComputedStyle(path).fill !== 'none');

test('A review of another member shows its hearts, on their profile and on the page of the film', async ({
  page,
  browser,
}) => {
  const { server, member, author } = await world(page, browser);
  const first = await write(server, author, 'First words.');
  await write(server, author, 'Second words.', { title: midnight });
  await write(server, author, '', { date: '2026-03-01' });
  const reader = await member();

  const button = await heart(await onProfile(reader.page, first, 'First words.'));
  await says(button, 0, false);
  expect(await filled(button), 'filled before').toBe(false);
  // The two reviews have the same number of hearts: their buttons must still have different names.
  await says(await heart(entries(reader.page).filter({ hasText: 'Second words.' })), 0, false);
  await expect(heartsIn(entries(reader.page))).toHaveCount(2);

  await press(button);
  await says(button, 1, true);
  expect(await filled(button), 'filled once given').toBe(true);
  await checkAccessibility(reader.page);

  const there = await heart(await onFilm(reader.page, first, 'First words.'));
  await says(there, 1, true);
  await checkAccessibility(reader.page);
  await press(there);
  await says(there, 0, false);
  await says(await heart(await onProfile(reader.page, first, 'First words.')), 0, false);

  // A friend's review comes first on the page of the film, with its button too.
  await befriend(server, reader, author);
  const friends = await heart(await onFilm(reader.page, first, 'First words.'));
  await press(friends);
  await says(friends, 1, true);
});

test('A member gives one heart at most to a review, even with two quick presses or two open tabs', async ({
  page,
  browser,
}) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'Only one heart.');
  const reader = await member();
  const readerId = await idOf(server, reader);
  const tab = await reader.page.context().newPage();
  const one = await heart(await onProfile(reader.page, viewing, 'Only one heart.'));
  const two = await heart(await onProfile(tab, viewing, 'Only one heart.'));

  const sent = await press(one);
  await press(two);
  await says(two, 1, true);
  expect(await held(server, viewing, readerId)).toBe(1);

  await Promise.all([replay(reader.page, sent), replay(reader.page, sent)]);
  expect(await held(server, viewing, readerId)).toBe(1);

  const button = await heart(await onProfile(reader.page, viewing, 'Only one heart.'));
  await says(button, 1, true);
  let open = 0;
  reader.page.on('request', () => open++);
  reader.page.on('requestfinished', () => open--);
  reader.page.on('requestfailed', () => open--);
  await button.dblclick();
  await expect.poll(() => open).toBe(0);
  const left = await held(server, viewing, readerId);
  expect(left).toBeLessThanOrEqual(1);
  await says(await heart(await onProfile(reader.page, viewing, 'Only one heart.')), left, left === 1);
});

test('The author sees the hearts of their reviews and cannot give themselves one', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'My own words.');
  await write(server, author, 'Nobody liked this yet.', { title: midnight });
  const reader = await member();
  const sent = await press(await heart(await onProfile(reader.page, viewing, 'My own words.')));

  const diary = await inDiary(page, 'My own words.');
  await expect(diary).toContainText('1 cœur', { timeout: 1000 });
  await expect(entries(page).filter({ hasText: 'Nobody liked this yet.' })).toContainText('0 cœur');
  await expect(heartsIn(entries(page))).toHaveCount(0);
  await checkAccessibility(page);

  const film = await onFilm(page, viewing, 'My own words.');
  await expect(film).toContainText('1 cœur');
  await expect(heartsIn(page.getByRole('main'))).toHaveCount(0);
  const profile = await onProfile(page, viewing, 'My own words.');
  await expect(profile).toContainText('1 cœur');
  await expect(heartsIn(entries(page))).toHaveCount(0);

  expect((await replay(page, sent)).status, 'a heart on one’s own review').toBeGreaterThanOrEqual(400);
  expect(await held(server, viewing, viewing.memberId), 'only the row of the viewing itself').toBe(1);
  await expect(await inDiary(page, 'My own words.')).toContainText('1 cœur');
});

test('A heart on a review that the member may not read is refused as if the review did not exist', async ({
  page,
  browser,
}) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'Among friends.', { who: 'friends' });
  const friend = await member();
  const stranger = await member();
  await befriend(server, friend, author);
  const button = await heart(await onProfile(friend.page, viewing, 'Among friends.'));
  const added = await press(button);
  const removed = await press(button);
  const strangerId = await idOf(server, stranger);

  for (const sent of [added, removed]) {
    expect(`${sent.url()} ${sent.postData()}`, 'the request names the viewing').toContain(viewing.id);
    const refused = await replay(stranger.page, sent);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused).toEqual(await replay(stranger.page, sent, { from: viewing.id, to: randomUUID() }));
  }
  expect(await held(server, viewing, strangerId)).toBe(0);
});

test('Changing the text of a review or who can read it keeps its hearts', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'Before any change.');
  const friend = await member();
  const stranger = await member();
  await befriend(server, friend, author);
  for (const other of [friend, stranger]) {
    await press(await heart(await onProfile(other.page, viewing, 'Before any change.')));
  }

  await change(page, viewing, { who: 'friends' });
  await expect(await inDiary(page, 'Before any change.')).toContainText('2 cœurs', { timeout: 1000 });
  await says(await heart(await onProfile(friend.page, viewing, 'Before any change.')), 2, true);
  await change(page, viewing, { text: 'Without a typo.' });
  await says(await heart(await onProfile(friend.page, viewing, 'Without a typo.')), 2, true);
  await change(page, viewing, { who: 'all' });
  await says(await heart(await onFilm(stranger.page, viewing, 'Without a typo.')), 2, true);
});

test('A viewing without a review has no heart, and emptying or deleting one removes its hearts', async ({
  page,
  browser,
}) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'Soon emptied.');
  const reader = await member();
  const readerId = await idOf(server, reader);
  const sent = await press(await heart(await onProfile(reader.page, viewing, 'Soon emptied.')));
  expect(await held(server, viewing, readerId)).toBe(1);

  await change(page, viewing, { text: '' });
  expect(await held(server, viewing, readerId), 'after emptying the review').toBe(0);
  await reader.page.goto(`/members/${viewing.memberId}`);
  await expect(entries(reader.page)).toHaveCount(1);
  await expect(heartsIn(entries(reader.page))).toHaveCount(0);
  expect((await replay(reader.page, sent)).status, 'no review, no heart').toBeGreaterThanOrEqual(400);
  expect(await held(server, viewing, readerId)).toBe(0);

  await change(page, viewing, { text: 'Written again.' });
  const button = await heart(await onProfile(reader.page, viewing, 'Written again.'));
  await says(button, 0, false);
  await press(button);
  await page.goto('/diary');
  await deleteViewing(page, lighthouse);
  await expect(entries(page)).toHaveCount(0);
  expect(await held(server, viewing, readerId), 'after deleting the viewing').toBe(0);
});

test('Deleting an account removes the hearts on its reviews and those it gave', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  const reader = await member();
  const third = await member();
  const mine = await write(server, author, 'Stays here.');
  const theirs = await write(server, reader, 'Leaves soon.', { title: midnight });
  const authorId = mine.memberId;
  const readerId = theirs.memberId;
  await press(await heart(await onProfile(reader.page, mine, 'Stays here.')));
  await press(await heart(await onProfile(page, theirs, 'Leaves soon.')));
  await press(await heart(await onProfile(third.page, theirs, 'Leaves soon.')));
  const thirdId = await idOf(server, third);
  expect(await held(server, theirs, authorId)).toBe(1);

  await openMyData(reader.page);
  await deleteAccount(reader.page);
  expect(await held(server, mine, readerId), 'given by the deleted account').toBe(0);
  expect(await held(server, theirs, authorId), 'received by the deleted account').toBe(0);
  expect(await held(server, theirs, thirdId), 'received by the deleted account').toBe(0);
  await says(await heart(await onProfile(third.page, mine, 'Stays here.')), 0, false);
});

/** Every object of a JSON file. */
function objects(node: unknown): object[] {
  if (!node || typeof node !== 'object') return [];
  return [node, ...Object.values(node).flatMap(objects)];
}

/** What the file holds under a key that speaks of hearts, in these objects. */
const underHearts = (nodes: object[]) =>
  nodes.flatMap((node) =>
    Object.entries(node)
      .filter(([key]) => /heart/i.test(key))
      .map(([, value]) => value as unknown),
  );

test('The data export lists the hearts given and the number received by each review, and no other member', async ({
  page,
  browser,
}) => {
  const { server, member, author } = await world(page, browser);
  const mine = await write(server, author, 'Liked twice.');
  const reader = await member();
  const third = await member();
  const theirs = await write(server, reader, 'Liked by me.', { title: midnight, date: '2026-02-03' });
  for (const other of [reader, third]) {
    await press(await heart(await onProfile(other.page, mine, 'Liked twice.')));
  }
  await press(await heart(await onProfile(page, theirs, 'Liked by me.')));

  await openMyData(page);
  const { data, text } = await download(page);
  const holder = objects(data).find((node) => Object.values(node).includes('Liked twice.'));
  expect(underHearts(holder ? [holder] : []), 'hearts received by the review').toEqual([2]);

  // The film and a date: of the viewing, or of the day the heart was given.
  const today = new Date().toISOString().slice(0, 10);
  const given = underHearts(objects(data)).filter(Array.isArray).flat();
  expect(given, 'hearts given').toHaveLength(1);
  const words = values(given[0]).map(String);
  expect(words).toContain(midnight);
  expect(words.some((word) => word.startsWith('2026-02-03') || word.startsWith(today))).toBe(true);

  for (const other of [reader, third]) {
    expect(text).not.toContain(other.name);
    expect(text).not.toContain(await idOf(server, other));
  }
});

test('The number of hearts shows, and the names of those who gave them do not', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'Who liked it?');
  const givers = [await member(), await member()];
  for (const other of givers) {
    await press(await heart(await onProfile(other.page, viewing, 'Who liked it?')));
  }
  const looking = await member();

  const item = await onProfile(looking.page, viewing, 'Who liked it?');
  await says(await heart(item), 2, false);
  for (const other of givers) await expect(looking.page.getByRole('main')).not.toContainText(other.name);

  const addresses = [
    `/api/members/${viewing.memberId}`,
    `/api/films/${viewing.filmId}/page`,
    `/api/films/${viewing.filmId}/reviews?from=0`,
    `/api/entries/${viewing.id}`,
    '/api/diary',
    '/api/export',
  ];
  const sent = await press(heartsIn(item));
  const answers = [(await replay(looking.page, sent)).text];
  for (const from of [page, looking.page]) {
    for (const address of addresses) {
      answers.push(await from.evaluate(async (url) => (await fetch(url)).text(), address));
    }
  }
  for (const other of givers) {
    expect(answers.join('\n')).not.toContain(other.name);
    expect(answers.join('\n')).not.toContain(await idOf(server, other));
  }
});

test('A visitor and a test account give no heart to the review of another member', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'For members.');
  const reader = await member();
  const readerId = await idOf(server, reader);
  const button = await heart(await onProfile(reader.page, viewing, 'For members.'));
  const added = await press(button);
  await press(button);

  const visitor = await otherPerson(browser, server);
  await visitor.goto('/');
  expect((await replay(visitor, added)).status).toBeGreaterThanOrEqual(400);

  const sql = 'UPDATE members SET test_until = ? WHERE display_name = ?';
  await server.rows(sql, Date.now() + 86_400_000, reader.name);
  expect((await replay(reader.page, added)).status).toBeGreaterThanOrEqual(400);
  expect(await held(server, viewing, readerId)).toBe(0);
  await expect(await inDiary(page, 'For members.')).toContainText('0 cœur');
});

test('The heart button works with a keyboard', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'Without a mouse.');
  const reader = await member();
  const button = await heart(await onProfile(reader.page, viewing, 'Without a mouse.'));

  await button.focus();
  await reader.page.keyboard.press('Enter');
  await says(button, 1, true);
  await expect(button).toBeFocused();
  await reader.page.keyboard.press('Space');
  await says(button, 0, false);
  await expect(button).toBeFocused();
});

test('A heart that cannot be saved goes back to how it was, and the screen says so', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  const viewing = await write(server, author, 'Out of reach.');
  const reader = await member();
  const button = await heart(await onProfile(reader.page, viewing, 'Out of reach.'));
  const alert = reader.page.getByRole('alert');
  const cut = () =>
    reader.page.route('**/api/**', (route) => (route.request().method() === 'GET' ? route.fallback() : route.abort()));

  await cut();
  await button.click();
  await expect(alert).toBeVisible();
  await says(button, 0, false);
  await checkAccessibility(reader.page);

  await reader.page.unroute('**/api/**');
  await press(button);
  await says(button, 1, true);
  await expect(alert).toHaveCount(0);

  await cut();
  await button.click();
  await expect(alert).toBeVisible();
  await says(button, 1, true);
});

test('The privacy page names the hearts on reviews and says who sees them', async ({ page }) => {
  await join(page);
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confidentialité');
  const text = await page.getByRole('main').innerText();
  const kept = text.split('Ce que cinedex garde')[1]?.split('Qui le voit')[0] ?? '';
  const whoSees = text.split('Qui le voit')[1]?.split('Vos droits')[0] ?? '';
  expect(kept).toMatch(/c(œ|oe)urs?/i);
  expect(whoSees).toMatch(/c(œ|oe)urs?/i);
  await checkAccessibility(page);
});
