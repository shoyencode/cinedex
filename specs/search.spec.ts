import { lighthouse, midnight, results, search } from './films';
import { join } from './members';
import { checkAccessibility, cutData, expect, test } from './support';

test('A member searches for a film by its title and sees the results', async ({ page }) => {
  await join(page);
  await search(page, 'phare');
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await expect(results(page).filter({ hasText: midnight })).toHaveCount(0);
});

test('A search with no result says so and suggests another search', async ({ page }) => {
  await join(page);
  await search(page, 'zzzz introuvable');
  await expect(page.getByText('Aucun film trouvé')).toBeVisible();
  await expect(page.getByText(/essayez un autre titre/i)).toBeVisible();
  await expect(results(page)).toHaveCount(0);
});

test('The search page is accessible', async ({ page }) => {
  await join(page);
  await search(page, 'phare');
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  await checkAccessibility(page);
});

test('A search result shows the title, the year and the poster of the film', async ({ page }) => {
  await join(page);
  await search(page, 'phare');
  const film = results(page).filter({ hasText: lighthouse });
  await expect(film).toContainText(/\b(19|20)\d{2}\b/);
  await expect(film.locator('img')).toHaveAttribute('src', /.+/);
});

test('The search text is never sent in an address', async ({ page, baseURL }) => {
  await join(page);
  const addresses: string[] = [];
  page.on('request', (request) => addresses.push(request.url()));
  await search(page, 'phare');
  await expect(results(page).filter({ hasText: lighthouse })).toBeVisible();
  // Posters come from elsewhere and may name the film: only our own addresses are looked at.
  const ours = [...addresses, page.url()].filter((address) => address.startsWith(baseURL ?? ''));
  expect(ours.filter((address) => address.includes('phare'))).toEqual([]);
});

test('A search or a list of members that fails says so and what to do', async ({ page }) => {
  await join(page);
  await cutData(page);
  await search(page, 'phare');
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);

  await page.goto('/members');
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);
});
