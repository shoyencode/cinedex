import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { BrowserContext } from '@playwright/test';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { expect } from './support';

/**
 * A server of its own for one test: the built application, as `npm run build` leaves it and as the preview server
 * runs it, on an empty database in memory with the migrations applied, and with secrets the test chooses. The
 * preview server has no OWNER_CODE, and its database is shared by every test.
 * The interface still comes from the preview server; only the requests under /api/ are answered here.
 * Nothing of the application is imported: it is only run, and its database looked at.
 */
export async function privateServer() {
  const started = Date.now();
  const output = '.cloudflare/output/v1/workers/default';
  const built = JSON.parse(readFileSync(`${output}/worker.config.json`, 'utf8'));
  const vars = Object.entries(built.env as Record<string, { type: string; value: string }>)
    .filter(([, binding]) => binding.type === 'text')
    .map(([name, binding]) => [name, binding.value]);

  const printed: string[] = [];
  const options = (secrets: Record<string, string>) =>
    convertV4MiniflareOptions({
      handleStructuredLogs: ({ message }) => printed.push(message),
      modules: true,
      scriptPath: `${output}/bundle/${built.manifest.mainModule}`,
      compatibilityDate: built.compatibilityDate,
      compatibilityFlags: built.compatibilityFlags,
      d1Databases: ['DB'],
      bindings: { ...Object.fromEntries(vars), ...secrets },
    });
  const application = new Miniflare(options({}));
  const database = () => application.getD1Database('DB');
  const db = await database();
  for (const statement of schema()) await db.prepare(statement).run();

  let served = false;
  async function serve(context: BrowserContext) {
    // Closed by the end of the test, whether it passed or not.
    if (!served) context.once('close', () => application.dispose());
    served = true;
    await context.route('**/api/**', async (route) => {
      const request = route.request();
      const headers = Object.entries(await request.allHeaders()).filter(([name]) => !name.startsWith(':'));
      const response = await application.dispatchFetch(request.url(), {
        method: request.method(),
        headers,
        body: request.postData(),
      });
      const answer = [...response.headers].filter(([name]) => !/encoding|content-length/.test(name));
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(answer),
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
  }

  /** As the owner does in the dashboard. */
  const setOwnerCode = (code: string) => application.setOptions(options({ OWNER_CODE: code }));

  async function rows(sql: string, ...values: (string | number)[]) {
    const { results } = await (await database())
      .prepare(sql)
      .bind(...values)
      .all();
    return results;
  }

  /** Moves the one passkey created since the test started to another day, after checking it was dated today. */
  async function datePasskey(day: number) {
    const created = await rows('SELECT credential_id AS id FROM passkeys WHERE created_at >= ?', started);
    expect(created, 'passkeys dated when they were created').toHaveLength(1);
    await rows('UPDATE passkeys SET created_at = ? WHERE credential_id = ?', day, String(created[0]?.id));
  }

  /** As if this much time had passed for the recovery links that are still to be used. */
  async function ageRecoveryLinks(time: number) {
    const sql = `UPDATE invitations SET expires_at = expires_at - ?
      WHERE kind = 'recover' AND used_at IS NULL RETURNING token_hash`;
    expect((await rows(sql, time)).length, 'recovery links in the database').toBeGreaterThan(0);
  }

  /** What the application printed: its logs. */
  const logs = () => printed.join('\n');

  return { serve, setOwnerCode, rows, datePasskey, ageRecoveryLinks, logs };
}

/** What the migrations end with, tables, indexes and triggers, one statement each. */
export function schema() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync('migrations').sort()) sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
  const sql = "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid";
  return sqlite
    .prepare(sql)
    .all()
    .map((row) => String(row.sql));
}
