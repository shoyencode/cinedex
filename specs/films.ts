import { expect, type Page } from '@playwright/test';

/** Invented films that mode "dev" serves in place of TMDB (TMDB_FIXTURES=1). */
export const lighthouse = 'Le Phare de papier';
export const midnight = 'Minuit à Valbrume';

/**
 * Opens the search page and searches for a title. Enter rather than a button: it submits a search form, and changes
 * nothing where the results follow what is typed.
 */
export async function search(page: Page, title: string) {
  await page.goto('/search');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rechercher un film');
  await page.getByLabel('Titre du film').fill(title);
  await page.getByLabel('Titre du film').press('Enter');
}

export function results(page: Page) {
  return page.getByRole('list', { name: 'Résultats' }).getByRole('listitem');
}

/** The films shown before anything is typed. */
export function popular(page: Page) {
  return page.getByRole('list', { name: 'Films populaires du moment' }).getByRole('listitem');
}

/** The films of the diary, one item per viewing. */
export function entries(page: Page) {
  return page.getByRole('list', { name: 'Films vus' }).getByRole('listitem');
}

type Viewing = { date: string; rating: string; review?: string };

/** Fills the form of a viewing, new or being changed. */
export async function fillViewing(page: Page, { date, rating, review }: Viewing) {
  await page.getByLabel('Date de visionnage').fill(date);
  await page.getByLabel(/^Note/).fill(rating);
  if (review) await page.getByLabel('Critique').fill(review);
}

/** Searches for a film and opens the form that adds it to the diary. */
export async function openNewViewing(page: Page, title: string) {
  await search(page, title);
  await results(page)
    .filter({ hasText: title })
    .getByRole('button', { name: /Ajouter au journal/ })
    .or(
      results(page)
        .filter({ hasText: title })
        .getByRole('link', { name: /Ajouter au journal/ }),
    )
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
}

/** Searches for a film, fills the form that adds it to the diary, and saves. */
export async function submitViewing(page: Page, title: string, viewing: Viewing) {
  await openNewViewing(page, title);
  await fillViewing(page, viewing);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
}

/** Adds a film to the diary and waits for the diary to show. */
export async function logViewing(page: Page, title: string, viewing: Viewing) {
  await submitViewing(page, title, viewing);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
}

/** From the diary: opens the form that changes the viewing of a film. */
export async function openViewing(page: Page, title: string) {
  const entry = entries(page).filter({ hasText: title });
  await entry
    .getByRole('button', { name: /Modifier/ })
    .or(entry.getByRole('link', { name: /Modifier/ }))
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
}

/** From the diary: deletes the viewing of a film. A confirmation by the browser is accepted, but not required. */
export async function deleteViewing(page: Page, title: string) {
  page.once('dialog', (dialog) => dialog.accept());
  await entries(page)
    .filter({ hasText: title })
    .getByRole('button', { name: /Supprimer/ })
    .click();
}
