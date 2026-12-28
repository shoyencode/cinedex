import type { APIRequestContext, Browser, Page, Request, Response } from '@playwright/test';
import { deleteViewing, entries, fillViewing, lighthouse, logViewing, openViewing, results, search } from './films';
import { join } from './members';
import { checkAccessibility, cutData, expect, holdData, test } from './support';

/** A second member, in their own browser, with one film rated and reviewed. */
async function memberWithReview(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const name = await join(page);
  const review = `Review of ${name}`;
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3.5', review });
  await page.context().close();
  return { name, review };
}

async function openProfile(page: Page, name: string) {
  await page.goto('/members');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Membres');
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
}

test("A member sees another member's profile, ratings and reviews", async ({ page, browser }) => {
  await join(page);
  const other = await memberWithReview(browser);
  await openProfile(page, other.name);
  const entry = entries(page).filter({ hasText: lighthouse });
  await expect(entry).toContainText('3,5');
  await expect(entry).toContainText(other.review);
  await checkAccessibility(page);
});

test('A visitor who is not signed in is refused the profiles, ratings and reviews of members', async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  await join(page);
  const other = await memberWithReview(browser);

  // Note which requests give a member the review, then send them again without a session.
  const responses: Response[] = [];
  page.on('response', (response) => responses.push(response));
  await openProfile(page, other.name);
  await expect(entries(page).filter({ hasText: other.review })).toBeVisible();
  const profile = page.url();
  const carrying: Response[] = [];
  for (const response of responses) {
    const body = await response.text().catch(() => '');
    if (body.includes(other.review)) carrying.push(response);
  }
  expect(carrying.length, 'requests that carried the review').toBeGreaterThan(0);

  const anonymous = await playwright.request.newContext({ baseURL });
  for (const response of carrying) {
    const request = response.request();
    const refused = await anonymous.fetch(request.url(), {
      method: request.method(),
      data: request.postData() ?? undefined,
      headers: { 'content-type': request.headers()['content-type'] ?? 'application/json', origin: baseURL ?? '' },
    });
    expect([401, 403], `status of ${request.url()}`).toContain(refused.status());
    expect(await refused.text()).not.toContain(other.review);
  }
  await anonymous.dispose();

  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await page.goto(profile);
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();
  await expect(page.getByText(other.review)).toHaveCount(0);
});

/** Does something in the interface, but keeps the requests that would write from reaching the server. */
async function heldBack(page: Page, action: () => Promise<void>) {
  const writes: Request[] = [];
  await page.route('**/api/**', (route) => {
    if (route.request().method() === 'GET') return route.continue();
    writes.push(route.request());
    return route.abort();
  });
  await action();
  await expect.poll(() => writes.length, 'requests that would write').toBeGreaterThan(0);
  await page.unroute('**/api/**');
  return writes;
}

/** Sends a request again, with the session of whoever owns `session`. */
function send(session: APIRequestContext, request: Request, origin: string) {
  // Without the author's cookie: the session that sends brings its own.
  const headers = Object.entries(request.headers()).filter(([name]) => name !== 'cookie');
  return session.fetch(request.url(), {
    method: request.method(),
    data: request.postData() ?? undefined,
    headers: { ...Object.fromEntries(headers), origin },
  });
}

test("A member cannot change or delete another member's diary entry, rating or review", async ({
  page,
  browser,
  baseURL,
}) => {
  const name = await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3.5', review: 'My own words.' });
  const intruder = await (await browser.newContext()).newPage();
  await join(intruder);
  await openProfile(intruder, name);
  const seen = entries(intruder).filter({ hasText: 'My own words.' });
  await expect(seen).toBeVisible();
  await expect(seen.getByRole('button', { name: /Modifier|Supprimer/ })).toHaveCount(0);
  await expect(seen.getByRole('link', { name: /Modifier|Supprimer/ })).toHaveCount(0);

  // The requests by which the author would change then delete the viewing.
  await openViewing(page, lighthouse);
  await fillViewing(page, { date: '2026-03-13', rating: '1', review: 'Changed words.' });
  const changes = await heldBack(page, () => page.getByRole('button', { name: 'Enregistrer' }).click());
  await page.goto('/diary');
  const deletions = await heldBack(page, () => deleteViewing(page, lighthouse));

  expect((await intruder.request.get('/api/me')).status(), 'the other member is signed in').toBe(200);
  for (const request of [...changes, ...deletions]) {
    const refused = await send(intruder.request, request, baseURL ?? '');
    expect([403, 404], `status of ${request.method()} ${request.url()}`).toContain(refused.status());
  }
  await page.goto('/diary');
  await expect(entries(page)).toContainText(['My own words.']);
  await expect(entries(page)).toContainText('3,5');

  // Sent by their author, the same requests work: the refusal was about who asked.
  for (const request of changes) expect((await send(page.request, request, baseURL ?? '')).ok()).toBe(true);
  await page.reload();
  await expect(entries(page)).toContainText(['Changed words.']);
  for (const request of deletions) expect((await send(page.request, request, baseURL ?? '')).ok()).toBe(true);
  await page.reload();
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
  await intruder.context().close();
});

/** A second member, in their own browser, with no film yet. Returns their name. */
async function newMember(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const name = await join(page);
  await page.context().close();
  return name;
}

test('A profile with no film says so', async ({ page, browser }) => {
  await join(page);
  await openProfile(page, await newMember(browser));
  await expect(page.getByText(/aucun film/i)).toBeVisible();
});

test('The search, the member list and a profile say when they are loading', async ({ page, browser }) => {
  await join(page);
  const name = await newMember(browser);
  const loading = page.getByRole('status').filter({ hasText: /chargement/i });

  await page.goto('/search');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rechercher un film');
  let release = await holdData(page);
  await search(page, 'phare');
  await expect(loading).toBeVisible();
  release();
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();

  // The shell has its own loading message: each screen is looked at only once it has asked for its data.
  const asksForData = () => page.waitForRequest((request) => /\/api\/(?!me$|auth\/)/.test(request.url()));
  release = await holdData(page);
  let asked = asksForData();
  await page.goto('/members');
  await asked;
  await expect(loading).toBeVisible();
  release();
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);

  release = await holdData(page);
  asked = asksForData();
  await page.reload();
  await asked;
  await expect(loading).toBeVisible();
  release();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
});

test('A search, a list of members or a profile that fails says so and what to do', async ({ page, browser }) => {
  await join(page);
  const name = await newMember(browser);
  await openProfile(page, name);
  const retry = page.getByRole('alert').filter({ hasText: /réessayez/i });
  const heading = page.getByRole('heading', { level: 1 });
  await cutData(page);
  await page.reload();
  // The heading shows the screen stayed: the alert of a diary that failed to load would not do.
  await expect(heading).not.toHaveText('Mon journal');
  await expect(retry).toBeVisible();

  await page.goto('/members');
  await expect(heading).toHaveText('Membres');
  await expect(retry).toBeVisible();

  await search(page, 'phare');
  await expect(retry).toBeVisible();
});
