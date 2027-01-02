import type { Page } from '@playwright/test';
import { download, openMyData, otherPerson, values } from './account';
import { createCategory, handNote, openCategories, save, score } from './categories';
import {
  deleteViewing,
  entries,
  fillViewing,
  lighthouse,
  logViewing,
  midnight,
  openNewViewing,
  openViewing,
  saveChange,
} from './films';
import { join } from './members';
import { checkAccessibility, expect, test } from './support';

/** A member with one category, and a viewing of « Le Phare de papier » noted 4.5 by hand, not scored yet. */
async function notedByHand(page: Page) {
  const name = await join(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '4.5' });
  return name;
}

/** Sets the category score of a saved viewing (0 clears it) and saves. */
async function saveScore(page: Page, value: number) {
  await openViewing(page, lighthouse);
  await score(page, 'Scénario', value);
  await saveChange(page);
}

/** What the slider of the note set by hand says, once the only score is cleared on a saved viewing. */
async function expectGivenBack(page: Page, text: string, title = lighthouse) {
  await openViewing(page, title);
  await score(page, 'Scénario', 0);
  // The form is already drawn, and the stars follow the key at once: no need to wait long.
  await expect(handNote(page)).toHaveAttribute('aria-valuetext', text, { timeout: 1000 });
}

test('Clearing the scores of a saved viewing gives back the note set by hand', async ({ page }) => {
  await notedByHand(page);
  await saveScore(page, 2);
  await expect(entries(page)).toContainText(['2 / 5']);

  await expectGivenBack(page, '4,5 sur 5');
  await saveChange(page);
  await expect(entries(page)).toContainText(['4,5 / 5']);
  await openViewing(page, lighthouse);
  await expect(handNote(page)).toHaveAttribute('aria-valuetext', '4,5 sur 5');

  // A note given on the form that creates the viewing, before its scores, is kept too.
  await openNewViewing(page, midnight);
  await fillViewing(page, { date: '2026-03-13', rating: '3' });
  await score(page, 'Scénario', 1);
  await save(page);
  await page.goto('/diary');
  await expectGivenBack(page, '3 sur 5', midnight);
});

test('Saving changed scores several times keeps the note set by hand', async ({ page }) => {
  await notedByHand(page);
  for (const value of [2, 3, 1]) await saveScore(page, value);
  await expect(entries(page)).toContainText(['1 / 5']);
  await expectGivenBack(page, '4,5 sur 5');
});

test('The note given back can be changed or removed, and the form shows what is saved', async ({ page }) => {
  await notedByHand(page);
  await saveScore(page, 2);
  await expectGivenBack(page, '4,5 sur 5');
  await handNote(page).fill('3');
  await saveChange(page);
  await expect(entries(page)).toContainText(['3 / 5']);

  await saveScore(page, 2);
  await expectGivenBack(page, '3 sur 5');
  // Changed and scored again before saving: the new note is the one kept.
  await handNote(page).fill('1');
  await score(page, 'Scénario', 5);
  await saveChange(page);
  await expectGivenBack(page, '1 sur 5');

  await handNote(page).fill('0');
  await saveChange(page);
  await expect(entries(page)).toContainText(['Sans note']);
  await saveScore(page, 2);
  await expectGivenBack(page, 'Sans note');
});

test('While there are category scores, the form says that their average replaces the note', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await openNewViewing(page, lighthouse);
  const sentence = page.getByText(/remplace votre note/i);
  await expect(sentence).toHaveCount(0);
  await score(page, 'Scénario', 4);
  await expect(sentence).toBeVisible({ timeout: 1000 });
  await expect(page.locator('[aria-hidden="true"]').getByText(/remplace votre note/i)).toHaveCount(0);
  await checkAccessibility(page);
  await score(page, 'Scénario', 0);
  await expect(sentence).toHaveCount(0);
});

test('The export holds the note set by hand that scores replaced, until the viewing is deleted', async ({ page }) => {
  await notedByHand(page);
  await saveScore(page, 2);
  await openMyData(page);
  expect(values((await download(page)).data)).toContain(4.5);

  await page.goto('/diary');
  await deleteViewing(page, lighthouse);
  await expect(entries(page)).toHaveCount(0);
  await openMyData(page);
  expect(values((await download(page)).data)).not.toContain(4.5);
});

test('Other members see the current note only, not the one set by hand', async ({ page, browser }) => {
  const name = await notedByHand(page);
  await saveScore(page, 2);

  const other = await otherPerson(browser);
  await join(other);
  await other.goto('/members');
  const answer = other.waitForResponse((response) => /\/api\/members\/./.test(response.url()));
  await other.getByRole('link', { name }).click();
  const received = values(await (await answer).json());
  await expect(entries(other)).toContainText(['2 / 5']);
  await expect(entries(other)).not.toContainText(['4,5']);
  expect(received).toContain(2);
  expect(received).not.toContain(4.5);
  await other.context().close();
});
