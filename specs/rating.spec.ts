import type { Locator, Page } from '@playwright/test';
import { entries, lighthouse, logViewing, openNewViewing, openViewing } from './films';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';

const stars = (page: Page) => page.getByRole('slider', { name: /^Note/ });
const lower = (page: Page) => page.getByRole('button', { name: "Baisser d'une demi-étoile" });
const raise = (page: Page) => page.getByRole('button', { name: "Monter d'une demi-étoile" });

async function expectRating(page: Page, text: string) {
  await expect(stars(page)).toHaveAttribute('aria-valuetext', text);
}

async function box(target: Locator) {
  await expect(target).toBeVisible();
  return (await target.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
}

async function save(page: Page) {
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
}

test('A member sets every rating in half stars with two buttons large enough for a finger', async ({ page }) => {
  await join(page);
  await openNewViewing(page, lighthouse);
  await expectRating(page, 'Sans note');
  for (const button of [lower(page), raise(page)]) {
    const { width, height } = await box(button);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  }

  for (const value of ['0,5', '1', '1,5', '2', '2,5', '3', '3,5', '4', '4,5', '5']) {
    await raise(page).click();
    await expectRating(page, `${value} sur 5`);
  }
  // At the top, the button may be disabled: either way the rating stays at 5.
  await raise(page).click({ force: true });
  await expectRating(page, '5 sur 5');
  await lower(page).click();
  await save(page);
  await expect(entries(page)).toContainText(['4,5 / 5']);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('A member sets a rating by touching the stars', async ({ page }) => {
    await join(page);
    await openNewViewing(page, lighthouse);
    const { width, height } = await box(stars(page));
    expect(height).toBeGreaterThanOrEqual(44);

    // The left half of the fourth star, the right end, the left then the right half of the first star, then the
    // fourth star again.
    for (const [position, text] of [
      [0.66, '3,5 sur 5'],
      [0.98, '5 sur 5'],
      [0.05, '0,5 sur 5'],
      [0.15, '1 sur 5'],
      [0.66, '3,5 sur 5'],
    ] as const) {
      await stars(page).tap({ position: { x: width * position, y: height / 2 } });
      await expectRating(page, text);
    }
    await save(page);
    await expect(entries(page)).toContainText(['3,5 / 5']);
  });
});

test('A member sets and saves a rating with the keyboard alone', async ({ page }) => {
  await join(page);
  await openNewViewing(page, lighthouse);
  await expectRating(page, 'Sans note');
  // From the top of the page, wherever the form puts them. A date field takes several presses of Tab.
  for (let press = 0; press < 30; press += 1) {
    if (
      await stars(page)
        .evaluate((input) => input === document.activeElement)
        .catch(() => false)
    )
      break;
    await page.keyboard.press('Tab');
  }
  await expect(stars(page)).toBeFocused();

  for (const [key, text] of [
    ['End', '5 sur 5'],
    ['ArrowLeft', '4,5 sur 5'],
    ['Home', 'Sans note'],
    ['ArrowRight', '0,5 sur 5'],
  ] as const) {
    await page.keyboard.press(key);
    await expectRating(page, text);
  }
  await raise(page).press('Enter');
  await expectRating(page, '1 sur 5');
  await lower(page).press('Space');
  await expectRating(page, '0,5 sur 5');

  await page.getByRole('button', { name: 'Enregistrer' }).press('Enter');
  await expect(entries(page)).toContainText(['0,5 / 5']);
});

test('The rating is named, written and announced to a screen reader as it changes', async ({ page }) => {
  await join(page);
  await openNewViewing(page, lighthouse);
  await expectRating(page, 'Sans note');
  await raise(page).click();
  await raise(page).click();
  await expect(page.getByRole('status').filter({ hasText: /^1( sur | \/ )5$/ })).toBeVisible();
  await lower(page).click();
  await expect(page.getByRole('status').filter({ hasText: /^0,5( sur | \/ )5$/ })).toBeVisible();
  await checkAccessibility(page);
});

test('A member finds the rating of a viewing on its stars and can remove it', async ({ page }) => {
  await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '4.5' });
  await openViewing(page, lighthouse);
  await expectRating(page, '4,5 sur 5');
  await stars(page).press('Home');
  await expectRating(page, 'Sans note');
  await save(page);

  await page.reload();
  await expect(entries(page)).toContainText(['Sans note']);
  await expect(entries(page)).not.toContainText(['4,5']);
});
