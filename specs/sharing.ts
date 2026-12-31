import { expect, type Page } from '@playwright/test';
import { openCategories } from './categories';

export const shareTitle = 'Ajouter des catégories';
export const alreadyThere = 'Déjà dans vos catégories';

export const shareForm = (page: Page) => page.getByRole('form', { name: 'Partager des catégories' });
export const shareField = (page: Page) => page.getByLabel('Lien à partager');
export const shared = (page: Page) => page.getByRole('list', { name: 'Catégories partagées' }).getByRole('listitem');
export const proposed = (page: Page) => page.getByRole('list', { name: 'Catégories proposées' }).getByRole('listitem');
export const confirmButton = (page: Page) => page.getByRole('button', { name: 'Ajouter à mes catégories' });

/** The item of one category in a list of shared or proposed ones. */
export const item = (list: ReturnType<typeof shared>, name: string) => list.filter({ hasText: name });

/** What the data of a link is: each category's name, then its genres as TMDB numbers them, or null for all. */
export type Shared = [string, number[] | null];

/** A link as the application writes one, or a wrong one written the same way. */
export const linkTo = (data: unknown) =>
  `/shared-categories#${Buffer.from(JSON.stringify(data)).toString('base64url')}`;

/** On the categories page: opens the choice of what to share. */
export async function openSharing(page: Page) {
  // Drawn with the list of categories: no need to wait long for it.
  await page.getByRole('button', { name: 'Partager des catégories' }).click({ timeout: 1000 });
  await expect(shareForm(page)).toBeVisible();
}

/** On the categories page: shares the named categories and returns the link. */
export async function shareCategories(page: Page, names: string[]) {
  await openSharing(page);
  for (const box of await shareForm(page).getByRole('checkbox').all()) await box.uncheck();
  for (const name of names) await shareForm(page).getByRole('checkbox', { name, exact: true }).check();
  await shareForm(page).getByRole('button', { name: 'Créer le lien' }).click();
  await expect(shareField(page)).toHaveValue(/\/shared-categories#.+/);
  return shareField(page).inputValue();
}

/** Opens a link as from a message: a new page load, even from another link. */
export async function openLink(page: Page, link: string) {
  await page.goto('about:blank');
  await page.goto(link);
  // The screen comes with the sign-in check: no need to wait long for it.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(shareTitle, { timeout: 2000 });
}

/** On the screen of a link: adds the named categories, and waits to be on one's categories. */
export async function addShared(page: Page, names: string[]) {
  await expect(shared(page).first()).toBeVisible();
  for (const box of await shared(page).getByRole('checkbox', { disabled: false }).all()) await box.uncheck();
  for (const name of names) await shared(page).getByRole('checkbox', { name, exact: true }).check();
  await confirmButton(page).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes catégories');
}

/** On the categories page: the list of proposals, which the screen shows at once. */
export async function expectProposals(page: Page) {
  await expect(proposed(page).first()).toBeVisible({ timeout: 1000 });
}

/** Opens one's categories again, from the diary. */
export async function reopenCategories(page: Page) {
  await openCategories(page);
  await expect(page.getByRole('status').filter({ hasText: /chargement/i })).toHaveCount(0);
}
