import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import pending from './pending.json' with { type: 'json' };

/**
 * Acceptance tests are written before the code. Until their mission is done, their titles are listed in
 * pending.json: they must fail, and the list must shrink as soon as they pass.
 */
export const test = base.extend<{ rules: undefined }>({
  rules: [
    async ({ page }, use, testInfo) => {
      testInfo.fail((pending as string[]).includes(testInfo.title), 'Waiting for its mission');
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await use(undefined);
      expect(errors, 'JavaScript errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

/** Automatic accessibility check (WCAG 2.2 AA) of what the page shows right now, then two faults that it does not see. */
export async function checkAccessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, help, nodes }) => `${id}: ${help} (${nodes.length})`)).toEqual([]);

  // Only the fields that open a keyboard or a list: the others never make an iPhone zoom.
  const others = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];
  const fields = page.locator(
    `:is(input, textarea, select):enabled${others.map((type) => `:not([type=${type}])`).join('')}`,
  );
  const smallFields = await fields.evaluateAll((all) =>
    all
      .filter((field) => field.checkVisibility({ visibilityProperty: true }))
      .filter((field) => Number.parseFloat(getComputedStyle(field).fontSize) < 16)
      .map((field) => `${field.outerHTML.slice(0, 80)}: ${getComputedStyle(field).fontSize}`),
  );
  expect(smallFields, 'fields under 16 px: an iPhone zooms the page when one is tapped').toEqual([]);

  const buttons = (await page.locator('body').ariaSnapshot()).matchAll(/^\s*- '?button "((?:[^"\\]|\\.)*)"/gm);
  const names = [...buttons].map(([, name]) => name);
  const twice = names.filter((name, index) => names.indexOf(name) !== index);
  expect(twice, 'buttons with the same name: nobody can tell which one acts on what').toEqual([]);
}

/** From now on the server keeps its data until `release` is called. */
export async function holdData(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/**', async (route) => {
    if (!/\/api\/(me$|auth\/)/.test(route.request().url())) await released;
    await route.continue();
  });
  return release;
}

/** From now on the server gives no data: only who is signed in, and sign-in itself, still answer. */
export async function cutData(page: Page) {
  await page.route('**/api/**', (route) =>
    /\/api\/(me$|auth\/)/.test(route.request().url()) ? route.continue() : route.abort(),
  );
}

/**
 * From now on what the viewing form saves leaves with this rating. The stars cannot enter a wrong one, and the
 * server must still refuse it.
 */
export async function sendRating(page: Page, rating: string) {
  await page.route('**/api/entries**', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    await route.continue({ postData: { ...request.postDataJSON(), rating } });
  });
}

export { expect };
