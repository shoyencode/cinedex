import { readdirSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { entries, openNewViewing } from './films';
import { expect } from './support';

export const clocks = 'La Saison des horloges';

/** The cards of the collection, one item per film. */
export const cards = (page: Page) => page.getByRole('list', { name: 'Mes cartes' }).getByRole('listitem');
export const card = (page: Page, title: string) => cards(page).filter({ hasText: title });

export const cardsLink = (page: Page) =>
  page.getByRole('navigation', { name: 'Écrans' }).getByRole('link', { name: 'Mes cartes', exact: true });

/** From any screen of a member: the collection, through the navigation. */
export async function openCards(page: Page) {
  // The navigation is drawn with the screen: no need to wait long for this link.
  await cardsLink(page).click({ timeout: 1000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes cartes');
}

/** Adds a viewing with a note, a review, both or neither, and waits for the diary. */
export async function addViewing(page: Page, title: string, { note, review }: { note?: string; review?: string }) {
  await openNewViewing(page, title);
  await page.getByLabel('Date de visionnage').fill('2026-03-12');
  if (note) await page.getByLabel(/^Note/).fill(note);
  if (review) await page.getByLabel('Critique').fill(review);
  await save(page);
}

/** From the diary: opens the viewing that shows this text, for a film seen more than once. */
export async function editViewing(page: Page, text: string) {
  await entries(page)
    .filter({ hasText: text })
    .getByRole('link', { name: /Modifier/ })
    .click();
  await expect(page.getByLabel('Critique')).toBeVisible();
}

export async function save(page: Page) {
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
}

/**
 * The daily task of the built application, on an empty database of its own with the migrations applied. It is only
 * run, and its database looked at: see private-server.ts, whose server cannot start the task.
 */
export async function dailyTask() {
  const output = '.cloudflare/output/v1/workers/default';
  const built = JSON.parse(readFileSync(`${output}/worker.config.json`, 'utf8'));
  const vars = Object.entries(built.env as Record<string, { type: string; value: string }>)
    .filter(([, binding]) => binding.type === 'text')
    .map(([name, binding]) => [name, binding.value]);
  const application = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: `${output}/bundle/${built.manifest.mainModule}`,
      compatibilityDate: built.compatibilityDate,
      compatibilityFlags: built.compatibilityFlags,
      d1Databases: ['DB'],
      bindings: Object.fromEntries(vars),
    }),
  );
  const db = await application.getD1Database('DB');
  for (const file of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${file}`, 'utf8').replace(/--.*$/gm, '');
    for (const statement of sql.split(';').filter((one) => one.trim())) await db.prepare(statement).run();
  }
  return {
    rows: async (sql: string, ...values: (string | number | null)[]) => {
      const { results } = await db
        .prepare(sql)
        .bind(...values)
        .all();
      return results;
    },
    run: async () => {
      const worker = await application.getWorker();
      await worker.scheduled({ cron: '17 3 * * *' });
    },
    stop: () => application.dispose(),
  };
}
