import { checkAccessibility, expect, test } from './support';

// Faults made once, that only a review had seen.

test('Every variable that the stylesheet uses is defined', async ({ page }) => {
  // The browser ignores a declaration that names a missing variable, without a word.
  await page.goto('/');
  let css = '';
  for (const sheet of await page.locator('link[rel="stylesheet"]').all()) {
    css += await (await page.request.get((await sheet.getAttribute('href')) ?? '')).text();
  }
  const defined = new Set([...css.matchAll(/[{;]\s*(--[\w-]+)\s*:/g)].map(([, name]) => name));
  const used = [...css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map(([, name]) => name);
  expect(used.length, 'variables found in the stylesheet').toBeGreaterThan(0);
  expect([...new Set(used)].filter((name) => !defined.has(name))).toEqual([]);
});

test('The accessibility check refuses small fields and buttons with the same name', async ({ page }) => {
  const show = (size: number, second: string) =>
    page.setContent(`<html lang="fr"><title>Essai</title><main><h1>Essai</h1>
      <label>Titre <input style="font-size: ${size}px"></label>
      <input type="submit" value="Chercher" style="font-size: 13px">
      <label>Fermé <input disabled style="font-size: 13px"></label>
      <input aria-label="Caché" style="font-size: 13px; visibility: hidden">
      <button>Retirer</button> <button>${second}</button></main></html>`);
  await show(16, 'Ajouter');
  await checkAccessibility(page);
  await show(15.2, 'Ajouter');
  await expect(checkAccessibility(page)).rejects.toThrow('fields under 16 px');
  await show(16, 'Retirer');
  await expect(checkAccessibility(page)).rejects.toThrow('buttons with the same name');
});
