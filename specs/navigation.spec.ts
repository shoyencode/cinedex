import { openAccount } from './account';
import { entries, lighthouse, logViewing, midnight, results } from './films';
import { join } from './members';
import { expect, test } from './support';

test('Changing screens and going back never loads the page again, and says where one is', async ({ page }) => {
  await join(page);
  // Gone as soon as the document is loaded again.
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  const sameDocument = () => page.evaluate(() => 'sameDocument' in window);

  await page.getByRole('link', { name: 'Membres', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Membres');
  await expect(page).toHaveTitle('Membres · cinedex');
  await expect(page.getByRole('main')).toBeFocused();
  expect(await sameDocument()).toBe(true);

  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  await expect(page).toHaveTitle('Mon journal · cinedex');
  await expect(page.getByRole('main')).toBeFocused();
  expect(await sameDocument()).toBe(true);
});

test('The list of viewings stays on screen while it loads again after a deletion', async ({ page }) => {
  await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3' });
  await logViewing(page, midnight, { date: '2026-03-14', rating: '4' });

  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/diary', async (route) => {
    await released;
    await route.continue();
  });
  const reload = page.waitForRequest('**/api/diary');
  page.once('dialog', (dialog) => dialog.accept());
  await entries(page)
    .filter({ hasText: midnight })
    .getByRole('button', { name: /Supprimer/ })
    .click();
  await reload;

  await expect(entries(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(page.getByText('Chargement…')).toHaveCount(0);
  release();
  await expect(entries(page).filter({ hasText: midnight })).toHaveCount(0);
});

test('Back from a film finds the search results again, even after choosing the current screen', async ({ page }) => {
  await join(page);
  const search = page.getByRole('link', { name: 'Ajouter un film', exact: true });
  await search.click();
  await page.getByLabel('Titre du film').fill(lighthouse);
  await page.getByLabel('Titre du film').press('Enter');
  await expect(results(page)).toContainText([lighthouse]);

  await search.click();
  await results(page)
    .getByRole('link', { name: /Ajouter au journal/ })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(lighthouse);
  await page.goBack();
  await expect(results(page)).toContainText([lighthouse]);
});

test('A change of screen shows the member who is signed in now', async ({ page, context }) => {
  const first = await join(page);
  await page.getByRole('link', { name: 'Membres', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Membres');

  // In another tab of the same browser, one member signs out and another one joins.
  const tab = await context.newPage();
  await tab.goto('/diary');
  await openAccount(tab);
  await tab.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(tab.getByRole('heading', { name: 'Se connecter' })).toBeVisible();
  const second = await join(tab);

  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  await openAccount(page);
  await expect(page.getByText(second, { exact: true })).toBeVisible();
  await expect(page.getByText(first, { exact: true })).toHaveCount(0);
});
