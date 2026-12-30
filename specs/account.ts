import { readFile } from 'node:fs/promises';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect } from './support';

/** A second person, in their own browser, on the server of the test when it has one of its own. */
export async function otherPerson(browser: Browser, server?: { serve: (context: BrowserContext) => Promise<void> }) {
  const context = await browser.newContext();
  await server?.serve(context);
  return context.newPage();
}

/**
 * From the diary or the members screen: shows what belongs to one's account, whether it sits at the bottom of the
 * diary or on a screen of its own, reached by « Mon compte ».
 */
export async function openAccount(page: Page) {
  const signOut = page.getByRole('button', { name: 'Se déconnecter' });
  const way = page.getByRole('link', { name: 'Mon compte', exact: true });
  await expect(signOut.or(way).first()).toBeVisible();
  if (!(await signOut.isVisible())) await way.click();
  await expect(signOut).toBeVisible();
}

/** From any signed-in screen: follows the links to the page where a member handles their data. */
export async function openMyData(page: Page) {
  await page.goto('/diary');
  await openAccount(page);
  await page.getByRole('link', { name: 'Mes données' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes données');
}

export const exportButton = (page: Page) =>
  page
    .getByRole('button', { name: 'Télécharger mes données' })
    .or(page.getByRole('link', { name: 'Télécharger mes données' }));

export const deleteButton = (page: Page) => page.getByRole('button', { name: 'Supprimer mon compte' });

/** On the data page: downloads the file and returns its name, its text and what it says as JSON. */
export async function download(page: Page) {
  const started = page.waitForEvent('download');
  await exportButton(page).click();
  const file = await started;
  const text = await readFile(await file.path(), 'utf8');
  return { name: file.suggestedFilename(), text, data: JSON.parse(text) as unknown };
}

/** Every value of a JSON file, whatever its keys are. */
export function values(data: unknown): unknown[] {
  return data && typeof data === 'object' ? Object.values(data).flatMap(values) : [data];
}

/** On the data page: asks for the deletion, confirms it and waits to be signed out. */
export async function deleteAccount(page: Page) {
  page.once('dialog', (dialog) => dialog.accept().catch(() => {}));
  await deleteButton(page).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();
}
