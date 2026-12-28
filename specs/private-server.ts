import type { BrowserContext } from '@playwright/test';

/**
 * A server of its own for one test: the real code of the API on an empty database in memory, with the time and the
 * secrets the test chooses. The preview server cannot do this: its clock is the real one and it has no OWNER_CODE.
 * The interface still comes from the preview server; only the requests under /api/ are answered here.
 */
export async function privateServer() {
  // Loaded by address, so that the type check of the tests does not take in the code of the Worker.
  const load = (path: string) => import(new URL(path, import.meta.url).href);
  const { respond } = await load('../worker/api.ts');
  const { testDatabase } = await load('../worker/test-db.ts');
  const { d1, rows } = testDatabase() as { d1: unknown; rows: (sql: string) => Record<string, unknown>[] };

  const env: Record<string, unknown> = {
    DB: d1,
    RP_ID: 'localhost',
    ORIGINS: 'http://localhost:4173',
    DEV_INVITATION: 'dev-member',
    DEV_OWNER_INVITATION: 'dev-owner',
  };
  const clock = { now: Date.now() };

  async function serve(context: BrowserContext) {
    await context.route('**/api/**', async (route) => {
      const request = route.request();
      const headers = Object.entries(await request.allHeaders()).filter(([name]) => !name.startsWith(':'));
      const body = request.postData();
      const asked = new Request(request.url(), { method: request.method(), headers, body });
      const response: Response = await respond(asked, env, clock.now);
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
  }

  return { env, clock, rows, serve };
}
