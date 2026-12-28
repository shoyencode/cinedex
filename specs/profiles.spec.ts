import type { Browser, Page, Response } from '@playwright/test';
import { entries, lighthouse, logViewing } from './films';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';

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
