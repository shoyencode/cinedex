import type { Browser, Page } from '@playwright/test';
import { deleteAccount, download, openMyData, otherPerson, values } from './account';
import { card, openCards } from './cards';
import { entries, fillViewing, lighthouse, midnight, openNewViewing, toReview } from './films';
import { done, importFile, type Row, reviewsCsv } from './import';
import { join } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, expect, test } from './support';

type Server = Awaited<ReturnType<typeof privateServer>>;
type Member = { page: Page; name: string };
type Who = 'all' | 'friends';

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

const question = 'Qui peut lire cette critique ?';
const choices = (page: Page) => page.getByRole('group', { name: question });
const everyone = (page: Page) => choices(page).getByRole('radio', { name: /^Tous les membres/ });
const friendsOnly = (page: Page) => choices(page).getByRole('radio', { name: /^Mes amis/ });

/** On the form of a viewing: the choice is there, or the test stops at once. */
async function choose(page: Page, who: Who) {
  await (who === 'all' ? everyone(page) : friendsOnly(page)).check({ timeout: 1000 });
}

async function chosen(page: Page, who: Who) {
  await expect(who === 'all' ? everyone(page) : friendsOnly(page)).toBeChecked({ timeout: 1000 });
}

/** Saves the form of a new viewing, which leads to the page of its film. */
async function saveNew(page: Page) {
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toReview(page)).toBeVisible();
}

/** Adds a viewing with a note and a review, read by those chosen. */
async function write(member: Member, text: string, who: Who, title = lighthouse) {
  await openNewViewing(member.page, title);
  await fillViewing(member.page, { date: '2026-03-12', rating: '4.5', review: text });
  await choose(member.page, who);
  await saveNew(member.page);
}

/** The viewings of a member, as the database holds them. */
async function viewingsOf(server: Server, { name }: Member) {
  const sql = `SELECT e.id, e.member_id AS memberId, e.film_id AS filmId FROM diary_entries e
    JOIN members m ON m.id = e.member_id WHERE m.display_name = ? ORDER BY e.created_at`;
  return (await server.rows(sql, name)) as { id: string; memberId: string; filmId: number }[];
}

/** The only viewing of a member. */
async function viewingOf(server: Server, member: Member) {
  const all = await viewingsOf(server, member);
  expect(all, `viewings of ${member.name}`).toHaveLength(1);
  return all[0] as { id: string; memberId: string; filmId: number };
}

async function openForm(page: Page, entryId: string) {
  await page.goto(`/entries/${entryId}`);
  await expect(page.getByLabel('Critique')).toBeVisible();
}

/** Changes who reads the review of a viewing, and its text if given. */
async function change(page: Page, entryId: string, who: Who, text?: string) {
  await openForm(page, entryId);
  await choose(page, who);
  if (text !== undefined) await page.getByLabel('Critique').fill(text);
  const saved = page.waitForResponse((response) => response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  expect((await saved).ok(), 'saved').toBe(true);
}

/** As « Membres » would leave them, once accepted or not. */
async function befriend(server: Server, asking: Member, asked: Member, accepted = true) {
  const sql = `INSERT INTO friendships (low_id, high_id, asked_by, created_at, accepted_at)
    SELECT min(a.id, b.id), max(a.id, b.id), a.id, 1, ${accepted ? 2 : 'NULL'} FROM members a, members b
    WHERE a.display_name = ? AND b.display_name = ?`;
  await server.rows(sql, asking.name, asked.name);
}

/** What the server answers this member at this address, as text. */
const answer = (page: Page, address: string) => page.evaluate(async (url) => (await fetch(url)).text(), address);

/** Every answer in which a review of this author could reach another member. */
async function reaching(page: Page, { memberId, filmId, id }: { memberId: string; filmId: number; id: string }) {
  const addresses = [
    `/api/members/${memberId}`,
    `/api/films/${filmId}/page`,
    `/api/films/${filmId}/reviews?from=0`,
    `/api/entries/${id}`,
    '/api/members',
    '/api/diary',
    '/api/cards',
    '/api/export',
  ];
  const all: string[] = [];
  for (const address of addresses) all.push(await answer(page, address));
  return all.join('\n');
}

/** The profile and the page of the film, which hold the same for a viewing without a review. */
async function shownToOthers(page: Page, { memberId, filmId }: { memberId: string; filmId: number }) {
  return [await answer(page, `/api/members/${memberId}`), await answer(page, `/api/films/${filmId}/page`)];
}

/** On the screens: whether this member reads this review, on the profile of its author and on the page of the film. */
async function reads(page: Page, author: Member, of: { memberId: string; filmId: number }, text: string, yes: boolean) {
  await page.goto(`/members/${of.memberId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(author.name);
  await expect(entries(page).first()).toBeVisible();
  await expect(page.getByText(text)).toHaveCount(yes ? 1 : 0);
  await page.goto(`/films/${of.filmId}`);
  await expect(toReview(page)).toBeVisible();
  await expect(page.getByText(text)).toHaveCount(yes ? 1 : 0);
}

const tables = async (server: Server) =>
  (await server.rows(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '!_cf%' ESCAPE '!'",
  )) as { name: string }[];

/** How many values of the whole database are this text. */
async function held(server: Server, text: string) {
  let count = 0;
  for (const { name } of await tables(server)) {
    count += values(await server.rows(`SELECT * FROM "${name}"`)).filter((value) => value === text).length;
  }
  return count;
}

const reviewRows = (server: Server, entryId: string) =>
  server.rows('SELECT * FROM reviews WHERE entry_id = ?', entryId);

test('The viewing form asks who can read the review, with all members chosen for a new one', async ({
  page,
  browser,
}) => {
  const { server, author } = await world(page, browser);
  await openNewViewing(page, lighthouse);
  await expect(choices(page)).toBeVisible({ timeout: 1000 });
  await expect(choices(page).getByRole('radio')).toHaveCount(2);
  await chosen(page, 'all');
  await fillViewing(page, { date: '2026-03-12', rating: '4.5', review: 'Kept close.' });
  await choose(page, 'friends');
  await checkAccessibility(page);

  // A save that fails keeps what was chosen.
  await page.route('**/api/entries', (route) => route.abort());
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await chosen(page, 'friends');
  await page.unroute('**/api/entries');
  await saveNew(page);

  const { id } = await viewingOf(server, author);
  await openForm(page, id);
  await chosen(page, 'friends');
  await expect(page.getByLabel('Critique')).toHaveValue('Kept close.');
  await change(page, id, 'all');
  await openForm(page, id);
  await chosen(page, 'all');
});

test('A review written before this choice is for all members, and its author can keep it for friends', async ({
  page,
  browser,
}) => {
  const { server, member, author } = await world(page, browser);
  await openNewViewing(page, lighthouse);
  await fillViewing(page, { date: '2026-03-12', rating: '4.5' });
  await saveNew(page);
  const viewing = await viewingOf(server, author);
  // As the version before wrote it.
  await server.rows("INSERT INTO reviews (entry_id, body, updated_at) VALUES (?, 'Written long ago.', 1)", viewing.id);
  await openForm(page, viewing.id);
  await chosen(page, 'all');

  const other = await member();
  await reads(other.page, author, viewing, 'Written long ago.', true);
  await change(page, viewing.id, 'friends');
  await reads(other.page, author, viewing, 'Written long ago.', false);
  await change(page, viewing.id, 'all');
  await reads(other.page, author, viewing, 'Written long ago.', true);
  expect(await held(server, 'Written long ago.')).toBe(1);
});

test('An imported review is for all members, and importing the file again never opens one kept for friends', async ({
  page,
  browser,
}) => {
  const { server, member, author } = await world(page, browser);
  const rows: Row[] = [
    { name: lighthouse, year: 1998, watched: '2026-03-12', rating: '4.5', review: 'Words from the file.' },
  ];
  await importFile(page, reviewsCsv(rows), 'reviews.csv');
  await expect(done(page)).toBeVisible();
  await expect(page.getByText(question)).toHaveCount(0);
  const viewing = await viewingOf(server, author);
  await openForm(page, viewing.id);
  await chosen(page, 'all');

  const other = await member();
  await reads(other.page, author, viewing, 'Words from the file.', true);
  await change(page, viewing.id, 'friends');
  await importFile(page, reviewsCsv(rows), 'reviews.csv');
  expect(await reviewRows(server, viewing.id), 'rows of reviews').toEqual([]);
  expect(await held(server, 'Words from the file.')).toBe(1);
  await reads(other.page, author, viewing, 'Words from the file.', false);
  await openForm(page, viewing.id);
  await chosen(page, 'friends');
});

test('A review kept for friends reaches its author and their friends only, on every screen', async ({
  page,
  browser,
}) => {
  const { server, member, author } = await world(page, browser);
  const text = 'Only for those close to me.';
  await write(author, text, 'friends');
  const viewing = await viewingOf(server, author);
  const friend = await member();
  const asked = await member();
  const stranger = await member();
  await befriend(server, friend, author);
  await befriend(server, asked, author, false);

  for (const other of [stranger, asked]) {
    await reads(other.page, author, viewing, text, false);
    expect(await reaching(other.page, viewing), 'sent to someone who is not a friend').not.toContain(text);
  }
  await reads(friend.page, author, viewing, text, true);
  await reads(page, author, viewing, text, true);
  await page.goto('/diary');
  await expect(entries(page)).toContainText([text]);

  // A test account sees only itself, and nobody sees it, friends or not.
  const setTest = (until: number | null) =>
    server.rows(`UPDATE members SET test_until = ${until ?? 'NULL'} WHERE display_name = ?`, friend.name);
  await setTest(Date.now() + 86_400_000);
  expect(await reaching(friend.page, viewing)).not.toContain(text);
});

test("On the page of a film, a friend's review kept for friends comes first, marked Ami", async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  await write(author, 'For my friends.', 'friends');
  const { filmId } = await viewingOf(server, author);
  const reader = await member();
  const stranger = await member();
  await write(stranger, 'For everyone, later.', 'all');
  await befriend(server, reader, author);

  await reader.page.goto(`/films/${filmId}`);
  const reviews = reader.page.getByRole('list', { name: 'Critiques' }).getByRole('listitem');
  await expect(reviews).toContainText(['For my friends.', 'For everyone, later.']);
  await expect(reviews.first().getByText('Ami', { exact: true })).toBeVisible();
  await expect(reviews.first()).toContainText(author.name);
  await checkAccessibility(reader.page);
});

test('Nothing tells the other members that a review kept for friends exists', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  await openNewViewing(page, lighthouse);
  await expect(choices(page)).toBeVisible({ timeout: 1000 });
  await fillViewing(page, { date: '2026-03-12', rating: '4.5' });
  await saveNew(page);
  const viewing = await viewingOf(server, author);
  const other = await member();
  const before = await shownToOthers(other.page, viewing);

  await change(page, viewing.id, 'friends', 'Nobody should guess this.');
  expect(await shownToOthers(other.page, viewing)).toEqual(before);
  await other.page.goto(`/members/${viewing.memberId}`);
  await expect(entries(other.page).filter({ hasText: lighthouse })).toContainText('4,5');
});

test('When a friendship ends, the reviews kept for friends close at once on both sides', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  await write(author, 'From the first.', 'friends');
  const friend = await member();
  await write(friend, 'From the second.', 'friends', midnight);
  const mine = await viewingOf(server, author);
  const theirs = await viewingOf(server, friend);
  await befriend(server, author, friend);
  await reads(page, friend, theirs, 'From the second.', true);
  await reads(friend.page, author, mine, 'From the first.', true);

  await page.goto('/members');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: `Retirer ${friend.name}` }).click();
  await expect(page.getByRole('button', { name: `Demander en ami : ${friend.name}` })).toBeVisible();

  await reads(page, friend, theirs, 'From the second.', false);
  await reads(friend.page, author, mine, 'From the first.', false);
  expect(await reaching(page, theirs)).not.toContain('From the second.');
  expect(await reaching(friend.page, mine)).not.toContain('From the first.');
});

test('The author sees on each of their reviews who can read it', async ({ page, browser }) => {
  const { server, author } = await world(page, browser);
  await write(author, 'The first words.', 'friends');
  await write(author, 'The second words.', 'all', midnight);
  const [first, second] = await viewingsOf(server, author);

  async function says(item: ReturnType<typeof entries>, who: Who) {
    const label = who === 'all' ? /tous les membres/i : /\bamis\b/i;
    const not = who === 'all' ? /\bamis\b/i : /tous les membres/i;
    await expect(item).toContainText(label);
    await expect(item).not.toContainText(not);
  }
  await page.goto('/diary');
  await says(entries(page).filter({ hasText: 'The first words.' }), 'friends');
  await says(entries(page).filter({ hasText: 'The second words.' }), 'all');
  await checkAccessibility(page);

  const onFilm = (text: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: text });
  await page.goto(`/films/${first?.filmId}`);
  await says(onFilm('The first words.'), 'friends');
  await page.goto(`/films/${second?.filmId}`);
  await says(onFilm('The second words.'), 'all');
});

test('A review kept for friends earns a card like any other', async ({ page, browser }) => {
  const { author } = await world(page, browser);
  await write(author, 'Worth a card.', 'friends');
  await expect(page.getByRole('status').filter({ hasText: 'Carte gagnée' })).toBeVisible();
  await openCards(page);
  await expect(card(page, lighthouse)).toHaveCount(1);
});

test('The data export gives the visibility of each review', async ({ page, browser }) => {
  const { author } = await world(page, browser);
  await write(author, 'Exported for friends.', 'friends');
  await write(author, 'Exported for all.', 'all', midnight);
  await openMyData(page);
  const { data } = await download(page);

  /** The object of the file that holds this text. */
  function holder(node: unknown, text: string): object | undefined {
    if (!node || typeof node !== 'object') return undefined;
    if (Object.values(node).includes(text)) return node;
    return Object.values(node)
      .map((child) => holder(child, text))
      .find(Boolean);
  }
  expect(Object.values(holder(data, 'Exported for friends.') ?? {})).toContain('friends');
  expect(Object.values(holder(data, 'Exported for all.') ?? {})).toContain('members');
});

test('The database keeps a review for friends outside the table of reviews for all members', async ({
  page,
  browser,
}) => {
  const { server, author } = await world(page, browser);
  await write(author, 'Added for friends.', 'friends');
  const added = await viewingOf(server, author);
  expect(await reviewRows(server, added.id), 'rows of reviews after adding').toEqual([]);
  expect(await held(server, 'Added for friends.')).toBe(1);

  await change(page, added.id, 'all');
  expect(await reviewRows(server, added.id)).toHaveLength(1);
  expect(await held(server, 'Added for friends.')).toBe(1);
  await change(page, added.id, 'friends', 'Changed for friends.');
  expect(await reviewRows(server, added.id), 'rows of reviews after changing').toEqual([]);
  expect(await held(server, 'Changed for friends.')).toBe(1);
  expect(await held(server, 'Added for friends.')).toBe(0);

  // Emptied, or gone with its viewing: nothing stays.
  await change(page, added.id, 'friends', '');
  expect(await held(server, 'Changed for friends.')).toBe(0);
  await change(page, added.id, 'friends', 'Until the account goes.');
  await openMyData(page);
  await deleteAccount(page);
  expect(await held(server, 'Until the account goes.')).toBe(0);
});

// What the version before this choice asks the database, copied from it: a return to it runs exactly these.
const visible = `(id = ?1 OR (test_until IS NULL AND EXISTS
  (SELECT 1 FROM members viewer WHERE viewer.id = ?1 AND viewer.test_until IS NULL)))`;
const friendIds = `SELECT high_id AS id FROM friendships WHERE low_id = ?1 AND accepted_at IS NOT NULL
  UNION ALL SELECT low_id FROM friendships WHERE high_id = ?1 AND accepted_at IS NOT NULL`;
const authors = `SELECT id, display_name AS name FROM members WHERE ${visible}`;
const signed = 'e.id, e.rating, r.body AS text, m.id AS authorId, m.name AS author';
const oldDiary = `SELECT e.id, e.member_id AS memberId, f.tmdb_id AS tmdbId, f.title, f.release_date AS releaseDate,
    f.poster_path AS posterPath, f.fetched_at AS fetchedAt, f.genre_ids AS genreIds, e.watched_on AS watchedOn, e.rating,
    e.hand_rating AS handRating, r.body AS review
  FROM diary_entries e JOIN films f ON f.tmdb_id = e.film_id LEFT JOIN reviews r ON r.entry_id = e.id`;
/** The diary of a member, as their profile and their own screen read it. ?1: the member. */
const oldProfile = `${oldDiary} WHERE e.member_id = ? ORDER BY e.watched_on DESC NULLS LAST, e.created_at DESC, e.id`;
/** One viewing, as its form reads it. ?1: the viewing. */
const oldForm = `${oldDiary} WHERE e.id = ?`;
/** The page of a film. ?1: who looks, ?2: the film. */
const oldFilmPage = `SELECT ${signed}
  FROM diary_entries e INDEXED BY diary_entries_reviewed
  CROSS JOIN (${authors}) m ON m.id = e.member_id
  CROSS JOIN reviews r ON r.entry_id = e.id
  WHERE e.film_id = ?2 AND e.reviewed = 1 AND e.member_id <> ?1
    AND e.member_id NOT IN (${friendIds}) ORDER BY e.watched_on DESC, e.created_at DESC LIMIT ?3 OFFSET ?4`;
/** The reviews of friends on that page. ?1: who looks, ?2: the viewings. */
const oldFriendsOnFilm = `SELECT ${signed} FROM json_each(?2) wanted
  CROSS JOIN diary_entries e ON e.id = wanted.value
  CROSS JOIN (${authors}) m ON m.id = e.member_id
  CROSS JOIN reviews r ON r.entry_id = e.id ORDER BY wanted.key`;

test('A return to the version before shows no review kept for friends to anyone else', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  await write(author, 'Never for the old version.', 'friends');
  const viewing = await viewingOf(server, author);
  const friend = await member();
  const stranger = await member();
  await befriend(server, friend, author);

  const found = [await server.rows(oldProfile, viewing.memberId), await server.rows(oldForm, viewing.id)];
  for (const other of [friend, stranger]) {
    const [row] = (await server.rows('SELECT id FROM members WHERE display_name = ?', other.name)) as { id: string }[];
    const viewer = row?.id ?? '';
    found.push(await server.rows(oldFilmPage, viewer, viewing.filmId, 21, 0));
    found.push(await server.rows(oldFriendsOnFilm, viewer, JSON.stringify([viewing.id])));
  }
  expect(values(found), 'the queries read the viewing').toContain(viewing.id);
  expect(values(found)).not.toContain('Never for the old version.');
});

test('A viewing reviewed in both places stays for friends, with the more recent text', async ({ page, browser }) => {
  const { server, member, author } = await world(page, browser);
  await write(author, 'Kept for friends.', 'friends');
  const viewing = await viewingOf(server, author);
  const friend = await member();
  const stranger = await member();
  await befriend(server, friend, author);

  // As the older version writes it, on a viewing that shows it no review.
  const add = 'INSERT INTO reviews (entry_id, body, updated_at) VALUES (?, ?, ?)';
  await server.rows(add, viewing.id, 'Written in the older version.', Date.now() + 60_000);
  async function shows(text: string, not: string) {
    await reads(friend.page, author, viewing, text, true);
    await expect(friend.page.getByText(not)).toHaveCount(0);
    await reads(page, author, viewing, text, true);
    await expect(page.getByText(not)).toHaveCount(0);
    const strangers = await reaching(stranger.page, viewing);
    expect(strangers).not.toContain(text);
    expect(strangers).not.toContain(not);
    await friend.page.goto(`/members/${viewing.memberId}`);
    await expect(entries(friend.page)).toHaveCount(1);
  }
  await shows('Written in the older version.', 'Kept for friends.');
  await server.rows('UPDATE reviews SET updated_at = 1 WHERE entry_id = ?', viewing.id);
  await shows('Kept for friends.', 'Written in the older version.');

  // The next save leaves one text, in one place.
  await openForm(page, viewing.id);
  await chosen(page, 'friends');
  await expect(page.getByLabel('Critique')).toHaveValue('Kept for friends.');
  await change(page, viewing.id, 'friends', 'Saved again.');
  expect(await reviewRows(server, viewing.id)).toEqual([]);
  expect(await held(server, 'Saved again.')).toBe(1);
  expect(await held(server, 'Kept for friends.')).toBe(0);
  expect(await held(server, 'Written in the older version.')).toBe(0);
});

test('The privacy page says who reads which review', async ({ page }) => {
  await join(page);
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confidentialité');
  const text = await page.getByRole('main').innerText();
  const whoSees = text.split('Qui le voit')[1]?.split('Vos droits')[0] ?? '';
  const sentences = whoSees.split(/(?<=\.)\s+/);
  expect(
    sentences.filter((sentence) => /critiques?/i.test(sentence) && /\bamis\b/i.test(sentence)),
    'a sentence of « Qui le voit » on the reviews kept for friends',
  ).not.toEqual([]);
  expect(whoSees).toMatch(/membres/i);
  await checkAccessibility(page);
});
