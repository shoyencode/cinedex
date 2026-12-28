import { lighthouse, midnight, results, search } from './films';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';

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
