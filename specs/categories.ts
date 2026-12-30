import { expect, type Page } from '@playwright/test';
import { openAccount } from './account';

export const newForm = (page: Page) => page.getByRole('form', { name: 'Nouvelle catégorie' });
export const editForm = (page: Page) => page.getByRole('form', { name: 'Modifier la catégorie' });
export const categories = (page: Page) => page.getByRole('list', { name: 'Mes catégories' }).getByRole('listitem');

/** From the diary: follows the link to the page of one's categories. */
export async function openCategories(page: Page) {
  await page.goto('/diary');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  await openAccount(page);
  // Drawn with the rest of the account: no need to wait long for this one.
  await page.getByRole('link', { name: 'Mes catégories' }).click({ timeout: 1000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes catégories');
}

/** Fills the fields of a category, new or being changed. No genre means all of them. */
export async function fillCategory(form: ReturnType<typeof newForm>, name: string, genres: string[] = []) {
  await form.getByLabel('Nom de la catégorie').fill(name);
  await form.getByRole('radio', { name: genres.length ? 'Certains genres' : 'Tous les genres' }).check();
  if (!genres.length) return;
  for (const box of await form.getByRole('checkbox').all()) await box.uncheck();
  for (const genre of genres) await form.getByRole('checkbox', { name: genre, exact: true }).check();
}

/** On the categories page: creates one and waits for it to be listed. */
export async function createCategory(page: Page, name: string, genres: string[] = []) {
  await fillCategory(newForm(page), name, genres);
  await page.getByRole('button', { name: 'Créer la catégorie' }).click();
  await expect(categories(page).filter({ hasText: name })).toBeVisible();
}

export async function openCategory(page: Page, name: string) {
  const item = categories(page).filter({ hasText: name });
  await item
    .getByRole('button', { name: /^Modifier/ })
    .or(item.getByRole('link', { name: /^Modifier/ }))
    .click();
  return editForm(page);
}

export async function deleteCategory(page: Page, name: string) {
  page.once('dialog', (dialog) => dialog.accept().catch(() => {}));
  await categories(page)
    .filter({ hasText: name })
    .getByRole('button', { name: /^Supprimer/ })
    .click();
}

/** In the viewing form: the stars and buttons of one category, in a group of its name. */
export const category = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
export const stars = (page: Page, name: string) => category(page, name).getByRole('slider');
/** The note set by hand, on the form of a viewing. */
export const handNote = (page: Page) => page.getByRole('slider', { name: 'Note', exact: true });
/** What the form says the average of the scores is. */
export const average = (page: Page) => page.getByRole('status').filter({ hasText: /Moyenne/ });

export async function score(page: Page, name: string, value: number) {
  await stars(page, name).press('Home');
  for (let half = 0; half < value * 2; half += 1) await stars(page, name).press('ArrowRight');
  await expectScore(page, name, value);
}

/** 0 is « Sans note ». */
export async function expectScore(page: Page, name: string, value: number) {
  const text = value ? `${value.toLocaleString('fr-FR')} sur 5` : 'Sans note';
  await expect(stars(page, name)).toHaveAttribute('aria-valuetext', text);
}

export async function expectAverage(page: Page, value: string) {
  await expect(average(page)).toHaveText(new RegExp(`Moyenne\\s*:\\s*${value} (/|sur) 5`));
}

/** Saves the viewing form and waits for the diary. */
export async function save(page: Page) {
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
}
