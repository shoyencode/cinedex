import type { Browser, Locator, Page, Response } from '@playwright/test';
import { deleteAccount, download, openMyData, otherPerson, values } from './account';
import { interceptWrite, replay } from './devices';
import { join } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, expect, test } from './support';

type Server = Awaited<ReturnType<typeof privateServer>>;
type Member = { page: Page; name: string };

/** As many members as asked for, each in their own browser, on a server of their own. The first uses `page`. */
async function members(page: Page, browser: Browser, count: number) {
  const server = await privateServer();
  await server.serve(page.context());
  const all: Member[] = [{ page, name: await join(page) }];
  while (all.length < count) {
    const other = await otherPerson(browser, server);
    all.push({ page: other, name: await join(other) });
  }
  return { server, all };
}

const line = (page: Page, name: string) =>
  page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name, exact: true }) });
const ask = (of: Locator) => of.getByRole('button', { name: /^Demander .*en ami/ });
const received = (page: Page) => page.getByRole('region', { name: /reçue/i });

/** The button is there, or the test stops at once. A confirmation by the browser is accepted, but not required. */
async function press(page: Page, button: Locator) {
  const accept = (dialog: { accept: () => Promise<void> }) => dialog.accept();
  page.once('dialog', accept);
  await button.click({ timeout: 1000 });
  page.off('dialog', accept);
}

/** Opens « Membres », once the list shows this member. */
async function showMembers(page: Page, name: string) {
  await page.goto('/members');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Membres');
  await expect(line(page, name)).toBeVisible();
}

const states = { friend: 'Ami', sent: 'Demande envoyée', received: 'Demande reçue' };

/** What « Membres », as it stands, says of this member. */
async function shows(page: Page, name: string, state: keyof typeof states | 'none') {
  const of = line(page, name);
  await expect(of).toBeVisible();
  if (state === 'none') await expect(ask(of)).toBeVisible({ timeout: 1000 });
  else await expect(of.getByText(states[state], { exact: true })).toBeVisible({ timeout: 1000 });
  for (const [key, text] of Object.entries(states))
    if (key !== state) await expect(of.getByText(text, { exact: true })).toHaveCount(0);
  if (state !== 'none') await expect(ask(of)).toHaveCount(0);
}

/** Opens « Membres » again, and looks at what it says of this member. */
async function sees(page: Page, name: string, state: keyof typeof states | 'none') {
  await showMembers(page, name);
  await shows(page, name, state);
}

async function request(from: Member, to: Member) {
  await showMembers(from.page, to.name);
  await press(from.page, ask(line(from.page, to.name)));
  await shows(from.page, to.name, 'sent');
}

async function befriend(from: Member, to: Member) {
  await request(from, to);
  await showMembers(to.page, from.name);
  await press(to.page, received(to.page).getByRole('button', { name: /^Accepter/ }));
  await shows(to.page, from.name, 'friend');
}

const end = (member: Member, other: Member) =>
  press(member.page, line(member.page, other.name).getByRole('button', { name: /^Retirer/ }));

test('Membres shows one state for each member, and a request received comes first', async ({ page, browser }) => {
  const { all } = await members(page, browser, 5);
  const [me, friend, asked, asking, stranger] = all as [Member, Member, Member, Member, Member];
  await befriend(me, friend);
  await request(me, asked);
  await request(asking, me);

  await sees(page, friend.name, 'friend');
  await shows(page, asked.name, 'sent');
  await shows(page, asking.name, 'received');
  await shows(page, stranger.name, 'none');
  await expect(ask(line(page, me.name))).toHaveCount(0);

  await expect(received(page)).toContainText(asking.name);
  await expect(received(page)).toContainText(/critiques.*amis/i);
  await expect(received(page).getByRole('button', { name: /^Accepter/ })).toBeVisible();
  await expect(received(page).getByRole('button', { name: /^Refuser/ })).toBeVisible();
  const top = async (of: Locator) => (await of.boundingBox())?.y ?? Number.NaN;
  expect(await top(received(page))).toBeLessThan(await top(line(page, friend.name)));
  // Until it is accepted, neither is a friend of the other.
  await sees(asking.page, me.name, 'sent');

  // Two requests at once: each button still says whose it answers.
  await request(stranger, me);
  await sees(page, stranger.name, 'received');
  await checkAccessibility(page);
});

test('A refused member sees no message about it, and can ask again', async ({ page, browser }) => {
  const [asking, asked] = (await members(page, browser, 2)).all as [Member, Member];
  await request(asking, asked);
  await showMembers(asked.page, asking.name);
  await press(asked.page, received(asked.page).getByRole('button', { name: /^Refuser/ }));
  await shows(asked.page, asking.name, 'none');
  await expect(received(asked.page)).toHaveCount(0);

  await sees(page, asked.name, 'none');
  await expect(page.getByRole('main')).not.toContainText(/refus/i);
  await befriend(asking, asked);
  await sees(page, asked.name, 'friend');
});

test('Two requests that cross make one friendship', async ({ page, browser }) => {
  const [first, second] = (await members(page, browser, 2)).all as [Member, Member];
  // The second page was opened before the first member asked: it still offers to ask.
  await showMembers(second.page, first.name);
  await request(first, second);
  await press(second.page, ask(line(second.page, first.name)));
  await expect(line(second.page, first.name).getByText('Ami', { exact: true })).toBeVisible();
  await sees(second.page, first.name, 'friend');
  await sees(page, second.name, 'friend');
  // One friendship: ending it once leaves nothing behind.
  await end(first, second);
  await shows(page, second.name, 'none');
  await sees(second.page, first.name, 'none');
  await expect(received(second.page)).toHaveCount(0);
});

test('Either friend ends a friendship and a request can be withdrawn, at once and without a message', async ({
  page,
  browser,
}) => {
  const [one, two] = (await members(page, browser, 2)).all as [Member, Member];
  const silent = /refus|retiré|annulé|mis fin|n.est plus/i;
  for (const [ending, other] of [
    [two, one],
    [one, two],
  ] as const) {
    await befriend(one, two);
    await showMembers(ending.page, other.name);
    await end(ending, other);
    await shows(ending.page, other.name, 'none');
    await sees(other.page, ending.name, 'none');
    await expect(other.page.getByRole('main')).not.toContainText(silent);
  }

  await request(one, two);
  await press(page, line(page, two.name).getByRole('button', { name: /^Annuler/ }));
  await shows(page, two.name, 'none');
  await sees(two.page, one.name, 'none');
  await expect(received(two.page)).toHaveCount(0);
  await expect(two.page.getByRole('main')).not.toContainText(silent);
});

test('Only the member concerned can accept a request or end a friendship', async ({ page, browser }) => {
  const [asking, asked, third] = (await members(page, browser, 3)).all as [Member, Member, Member];
  await request(asking, asked);
  await showMembers(asked.page, asking.name);
  const accept = await interceptWrite(asked.page, () =>
    press(asked.page, received(asked.page).getByRole('button', { name: /^Accepter/ })),
  );
  // Neither someone else nor the one who asked can accept it.
  await replay(third.page, accept);
  await replay(page, accept);
  await sees(asked.page, asking.name, 'received');
  await replay(asked.page, accept);
  await sees(page, asked.name, 'friend');

  const remove = await interceptWrite(page, () => end(asking, asked));
  await replay(third.page, remove);
  await sees(page, asked.name, 'friend');
  await replay(page, remove);
  await sees(page, asked.name, 'none');
});

/** Everything the API answers while « Membres », then the profile of this member, open and load. */
async function sent(page: Page, name: string) {
  const answers: Promise<string>[] = [];
  const keep = (response: Response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith('/api/')) answers.push(response.text().then((body) => pathname + body));
  };
  page.on('response', keep);
  await showMembers(page, name);
  await line(page, name).getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(page.getByText(/aucun film/i)).toBeVisible();
  page.off('response', keep);
  // The same answer may be asked for more than once.
  return [...new Set(await Promise.all(answers))].sort();
}

test('A member sees their own friends and requests, never those of others', async ({ page, browser }) => {
  const [me, one, two, three] = (await members(page, browser, 4)).all as [Member, Member, Member, Member];
  const before = await sent(page, one.name);
  expect(before.join()).toContain(one.name);
  await befriend(one, two);
  await request(three, two);
  expect(await sent(page, one.name), 'nothing about the others reaches this member').toEqual(before);
  await sees(page, one.name, 'none');
  await shows(page, two.name, 'none');
  await shows(page, three.name, 'none');
  await expect(received(me.page)).toHaveCount(0);
});

/** Makes a member a test account for a day, or an ordinary member again. */
const setTest = (server: Server, { name }: Member, on: boolean) =>
  server.rows(`UPDATE members SET test_until = ${on ? Date.now() + 86_400_000 : 'NULL'} WHERE display_name = ?`, name);

test('A test account can neither ask nor be asked to be a friend', async ({ page, browser }) => {
  const { server, all } = await members(page, browser, 2);
  const [me, other] = all as [Member, Member];
  await showMembers(page, other.name);
  const asking = await interceptWrite(page, () => press(page, ask(line(page, other.name))));
  for (const tester of [other, me]) {
    await setTest(server, tester, true);
    const status = await replay(page, asking);
    expect(status, 'asking with a test account').toBeGreaterThanOrEqual(400);
    expect(status, 'asking with a test account').toBeLessThan(500);
    if (tester === me) {
      await showMembers(page, me.name);
      await expect(ask(page.getByRole('main'))).toHaveCount(0);
    }
    await setTest(server, tester, false);
    await sees(other.page, me.name, 'none');
  }
  // The same request between two members: the refusal was about the test account.
  await replay(page, asking);
  await sees(other.page, me.name, 'received');
});

test('On the page of a film the reviews of friends come first, marked Ami', async ({ page, browser }) => {
  const { server, all } = await members(page, browser, 4);
  const [me, friend, pending, asker] = all as [Member, Member, Member, Member];
  await befriend(me, friend);
  await befriend(asker, me);
  await request(pending, me);
  // A friendship of others marks nobody.
  await befriend(pending, friend);

  const film = `INSERT INTO films (tmdb_id, title, release_date, genre_ids, fetched_at)
    VALUES (900001, 'Le Phare de papier', '1998-05-06', '[18]', ?)`;
  await server.rows(film, Date.now());
  /** A viewing of the film with a review, by a member found by name. */
  async function review(name: string, on: string, text: string) {
    const time = Date.parse(on);
    const add = `INSERT INTO diary_entries (id, member_id, film_id, watched_on, rating, source, created_at)
      SELECT ?, id, 900001, ?, 8, 'app', ? FROM members WHERE display_name = ?`;
    await server.rows(add, text, on, time, name);
    await server.rows('INSERT INTO reviews (entry_id, body, updated_at) VALUES (?, ?, ?)', text, text, time);
  }
  // The friend saw it first: more reviews than one answer holds are more recent.
  await review(friend.name, '2026-01-10', 'By a friend.');
  await review(asker.name, '2026-01-09', 'By a friend who asked.');
  await review(pending.name, '2026-04-10', 'By someone who only asked.');
  for (let index = 10; index <= 30; index += 1) {
    await server.rows(
      "INSERT INTO members (id, display_name, role, created_at) VALUES (?, ?, 'member', 1)",
      `other-${index}`,
      `Other ${index}`,
    );
    await review(`Other ${index}`, `2026-03-${index}`, `Review number ${index}.`);
  }

  const reviews = page.getByRole('list', { name: 'Critiques' }).getByRole('listitem');
  const mark = reviews.getByText('Ami', { exact: true });
  await page.goto('/films/900001');
  await expect(reviews).toHaveCount(20);
  await expect(reviews.first()).toContainText('By a friend.');
  await expect(reviews.first().getByText('Ami', { exact: true })).toBeVisible();
  await expect(reviews.nth(1)).toContainText('By a friend who asked.');
  await expect(reviews.nth(2)).toContainText('By someone who only asked.');
  await expect(reviews.nth(3)).toContainText('Review number 30.');
  await expect(mark).toHaveCount(2);
  await checkAccessibility(page);
  await page.getByRole('button', { name: 'Voir plus de critiques' }).click();
  await expect(reviews).toHaveCount(24);
  await expect(reviews.filter({ hasText: 'By a friend.' })).toHaveCount(1);
  await expect(mark).toHaveCount(2);

  await showMembers(page, friend.name);
  await end(me, friend);
  await shows(page, friend.name, 'none');
  await page.goto('/films/900001');
  await expect(reviews.first()).toContainText('By a friend who asked.');
  await expect(reviews.nth(1)).toContainText('By someone who only asked.');
  await expect(mark).toHaveCount(1);
});

test('The export lists friends and requests by name, and deleting an account removes them', async ({
  page,
  browser,
}) => {
  const { server, all } = await members(page, browser, 6);
  const [me, friend, asked, asking, stranger, asker] = all as [Member, Member, Member, Member, Member, Member];
  await befriend(me, friend);
  await befriend(asker, me);
  await request(me, asked);
  await request(asking, me);
  await request(asked, stranger);
  await openMyData(page);
  const names = values((await download(page)).data);
  for (const { name } of [friend, asker, asked, asking]) expect(names).toContain(name);
  expect(names).not.toContain(stranger.name);

  // One who was asked and accepted, one still asked, and one who asked: each leaves nothing behind.
  for (const gone of [friend, asker, asked, asking]) {
    const [row] = await server.rows('SELECT id FROM members WHERE display_name = ?', gone.name);
    await openMyData(gone.page);
    await deleteAccount(gone.page);
    const tables = await server.rows(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '!_cf%' ESCAPE '!'",
    );
    for (const { name } of tables) {
      const held = await server.rows(`SELECT * FROM "${name}"`);
      expect(values(held), `rows of ${name}`).not.toContain(row?.id);
    }
    await openMyData(page);
    expect((await download(page)).text).not.toContain(gone.name);
  }
});

test('The privacy page names friends and friend requests', async ({ page }) => {
  await join(page);
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confidentialité');
  await expect(page.getByRole('main')).toContainText(/\bamis\b/i, { timeout: 1000 });
  await expect(page.getByRole('main')).toContainText(/demandes? (d.ami|en attente|envoyées|reçues)/i);
});

test('Membres says when there is nobody else, and when a request could not be sent', async ({ page, browser }) => {
  const { server, all } = await members(page, browser, 1);
  await page.goto('/members');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Membres');
  await expect(page.getByText(/aucun autre membre/i)).toBeVisible({ timeout: 1000 });
  await checkAccessibility(page);

  // The list alone is held, then cut: the rest still answers from the server of this test.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/members', async (route) => {
    await held;
    await route.fallback();
  });
  await page.reload();
  await expect(
    page
      .getByRole('main')
      .getByRole('status')
      .filter({ hasText: /chargement/i }),
  ).toBeVisible();
  await checkAccessibility(page);
  release();
  await expect(page.getByText(/aucun autre membre/i)).toBeVisible();
  await page.unroute('**/api/members');
  await page.route('**/api/members', (route) => route.abort());
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: /réessayez/i })).toBeVisible();
  await checkAccessibility(page);
  await page.unroute('**/api/members');

  const other = await otherPerson(browser, server);
  const name = await join(other);
  await showMembers(page, name);
  await page.route('**/api/**', (route) => (route.request().method() === 'GET' ? route.fallback() : route.abort()));
  await press(page, ask(line(page, name)));
  await expect(page.getByRole('alert').filter({ hasText: /réessayez/i })).toBeVisible();
  await expect(ask(line(page, name))).toBeVisible();
  await expect(line(page, all[0]?.name ?? '').getByRole('button')).toHaveCount(0);
  await checkAccessibility(page);
});
