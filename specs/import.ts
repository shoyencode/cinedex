import type { Page } from '@playwright/test';
import { openAccount } from './account';
import { expect } from './support';

/** The title and the heading of the import screen, and the link to it in the account. */
export const importTitle = 'Importer depuis Letterboxd';

/** From any signed-in screen: follows the link of the account to the import. */
export async function openImport(page: Page) {
  await page.goto('/diary');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  await openAccount(page);
  // Drawn with the rest of the account: no need to wait long for this one.
  const link = page.getByRole('link', { name: importTitle });
  await expect(link).toBeVisible({ timeout: 200 });
  await link.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(importTitle);
}

export const fileField = (page: Page) => page.getByLabel('Fichier diary.csv ou reviews.csv');
export const done = (page: Page) => page.getByRole('status').filter({ hasText: 'Import terminé' });
export const notImported = (page: Page) =>
  page.getByRole('list', { name: 'Lignes non importées' }).getByRole('listitem');

/** On the import screen: chooses a file of this content and asks for its import. */
export async function send(page: Page, content: string, name = 'diary.csv') {
  await fileField(page).setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(content) });
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
}

/** From any signed-in screen: imports a file and waits for the end. */
export async function importFile(page: Page, content: string, name?: string) {
  await openImport(page);
  await send(page, content, name);
  await expect(done(page)).toBeVisible();
}

/** The diary, loaded again. */
export async function openDiary(page: Page) {
  await page.goto('/diary');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
}

// The columns and the format of a real export, as seen in one of them (cinedex issue #41): no byte order mark,
// Windows line ends, a « https://boxd.it/… » link for the entry, « Yes » or nothing under Rewatch.
export const diaryColumns = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date'.split(',');
export const reviewColumns = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date'.split(',');

/** An invented row. A value that is not given is left empty. */
export type Row = {
  name: string;
  /** Left out: the export may give none. */
  year?: number;
  watched?: string;
  rating?: string;
  review?: string;
  logged?: string;
  uri?: string;
  tags?: string;
  rewatch?: 'Yes';
};

function csv(columns: string[], rows: Row[]) {
  const values = (row: Row): Record<string, string> => ({
    Date: row.logged ?? '2026-06-30',
    Name: row.name,
    Year: String(row.year ?? ''),
    'Letterboxd URI': row.uri ?? 'https://boxd.it/invented',
    Rating: row.rating ?? '',
    Rewatch: row.rewatch ?? '',
    Review: row.review ?? '',
    Tags: row.tags ?? '',
    'Watched Date': row.watched ?? '',
  });
  const cell = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  const lines = [columns, ...rows.map((row) => columns.map((column) => values(row)[column] ?? ''))];
  return `${lines.map((line) => line.map(cell).join(',')).join('\r\n')}\r\n`;
}

export const diaryCsv = (rows: Row[]) => csv(diaryColumns, rows);
export const reviewsCsv = (rows: Row[]) => csv(reviewColumns, rows);
export { csv };
