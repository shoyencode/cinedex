import { join } from './members';
import { checkAccessibility, expect, test } from './support';

test('The "À propos" page credits TMDB and links to the source code', async ({ page }) => {
  await join(page);
  await page.goto('/about');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('À propos');
  await expect(page.getByRole('img', { name: /TMDB/ })).toBeVisible();
  await expect(
    page.getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.'),
  ).toBeVisible();
  await expect(page.getByText(/certifié par TMDB/i)).toBeVisible();
  await expect(page.locator('a[href^="https://github.com/shoyencode/cinedex"]')).toBeVisible();
  await checkAccessibility(page);
});
