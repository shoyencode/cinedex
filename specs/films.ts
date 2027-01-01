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

/** On the page of a film: what opens the form that adds it to the diary. */
export const toReview = (page: Page) =>
  page.getByRole('link', { name: 'Noter et critiquer' }).or(page.getByRole('button', { name: 'Noter et critiquer' }));

/** After a film was chosen: from the page of the film, shows the form that adds it. */
export async function openForm(page: Page, title: string) {
  await toReview(page).click();
  await expect(page.getByLabel('Date de visionnage')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
}

/** Searches for a film and opens the form that adds it to the diary. */
export async function openNewViewing(page: Page, title: string) {
  await search(page, title);
  await results(page).filter({ hasText: title }).getByRole('link').click();
  await openForm(page, title);
}

/** Searches for a film, fills the form that adds it to the diary, and saves. */
export async function submitViewing(page: Page, title: string, viewing: Viewing) {
  await openNewViewing(page, title);
  await fillViewing(page, viewing);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
}

const diaryHeading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Mon journal' });

/** Saves the form of a new viewing, then shows the diary. */
export async function saveToDiary(page: Page) {
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await showDiary(page);
}

/** Saves the form of a viewing changed from the diary, which leads straight back to it. */
export async function saveChange(page: Page) {
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(diaryHeading(page)).toBeVisible();
}

/** After a new viewing was saved, on the page of the film: shows the diary through the navigation. */
export async function showDiary(page: Page) {
  await expect(toReview(page)).toBeVisible();
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(diaryHeading(page)).toBeVisible();
}

/** Adds a film to the diary and shows the diary. */
export async function logViewing(page: Page, title: string, viewing: Viewing) {
  await submitViewing(page, title, viewing);
  await showDiary(page);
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
