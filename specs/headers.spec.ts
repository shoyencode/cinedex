import type { APIResponse, Page, Response } from '@playwright/test';
import { download, openAccount, openMyData } from './account';
import { entries, lighthouse, logViewing, openViewing, popular } from './films';
import { diaryCsv, importFile } from './import';
import { createInvitation, join, ownerInvitationLink } from './members';
import { expect, test } from './support';

const posters = 'https://image.tmdb.org';
const aYear = 31_536_000;

/** The headers that every answer of the application carries. */
function expectSafe(answer: Response | APIResponse) {
  const headers = answer.headers();
  const address = answer.url();
  expect(headers['x-content-type-options'], address).toBe('nosniff');
  expect(['same-origin', 'no-referrer'], address).toContain(headers['referrer-policy']);
  const age = Number(/max-age=(\d+)/.exec(headers['strict-transport-security'] ?? '')?.[1]);
  expect(age, address).toBeGreaterThanOrEqual(aYear);
}

/** Opens a screen, which must come with a content security policy. */
async function open(page: Page, address: string) {
  const answer = await page.goto(address);
  // Going from one `#` to another on the same screen asks the server for nothing.
  if (answer) expect(answer.headers()['content-security-policy'], address).toContain("default-src 'self'");
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** Everything the browser refuses from now on because of the policy, on every screen of this page. */
async function watchViolations(page: Page) {
  const refused: string[] = [];
  await page.exposeFunction('reportViolation', (violation: string) => refused.push(violation));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = (window as unknown as { reportViolation: (violation: string) => void }).reportViolation;
      report(`${event.violatedDirective} ${event.blockedURI} on ${location.pathname}`);
    });
  });
  // What the browser refuses outside of a document, such as a manifest, is only said in the console.
  page.on('console', (message) => {
    if (/content security policy/i.test(message.text())) refused.push(message.text());
  });
  return refused;
}

/** Every image of the screen has been drawn. */
async function expectImagesDrawn(page: Page) {
  for (const image of await page.locator('img:visible').all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((one: HTMLImageElement) => one.complete && one.naturalWidth > 0)).toBe(true);
  }
}

test('Every screen and file comes with the security headers', async ({ page }) => {
  const files: Response[] = [];
  page.on('response', (answer) => {
    const { origin, pathname } = new URL(answer.url());
    if (origin === 'http://localhost:4173' && !pathname.startsWith('/api/')) files.push(answer);
  });
  for (const screen of ['/', '/diary', '/join#dev-member', '/setup', '/recover#unknown', '/api/me', '/no/such/page']) {
    const answer = await page.goto(screen);
    expect(answer, screen).not.toBeNull();
    expectSafe(answer as Response);
  }
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  // The picture of the home screen is asked for after the page has loaded: wait until every kind has arrived.
  await expect
    .poll(() => files.map((answer) => answer.request().resourceType()))
    .toEqual(expect.arrayContaining(['document', 'script', 'stylesheet', 'font', 'image']));
  for (const answer of files) expectSafe(answer);
  for (const file of ['/icon.svg', '/tmdb-logo.svg', '/manifest.webmanifest']) {
    expectSafe(await page.request.get(file));
  }
});

test('Every answer of the API comes with the security headers, refusals included', async ({ page, baseURL }) => {
  const own = { origin: baseURL ?? '' };
  const answers = [
    [200, await page.request.get('/api/health')],
    [401, await page.request.get('/api/me')],
    [404, await page.request.get('/api/nothing/at/all')],
    [403, await page.request.post('/api/search', { data: {}, headers: { origin: 'https://elsewhere.example' } })],
  ] as const;
  for (const [status, answer] of answers) {
    expect(answer.status(), answer.url()).toBe(status);
    expectSafe(answer);
  }
  await join(page);
  for (const answer of [
    await page.request.get('/api/me'),
    await page.request.post('/api/entries', { data: {}, headers: own }),
  ]) {
    expectSafe(answer);
  }
});

test('The page only accepts what comes from the application, and posters from TMDB', async ({ page }) => {
  const answer = await page.goto('/');
  const policy = answer?.headers()['content-security-policy'] ?? '';
  const directives = new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name as string, sources]),
  );
  expect(directives.get('default-src'), 'default-src').toEqual(["'self'"]);
  expect(directives.get('frame-ancestors'), 'frame-ancestors').toEqual(["'none'"]);
  expect(directives.get('object-src'), 'object-src').toEqual(["'none'"]);
  for (const name of ['base-uri', 'form-action']) {
    expect(["'self'", "'none'"], name).toContain(directives.get(name)?.join(' '));
  }
  for (const [name, sources] of directives) {
    const allowed = name === 'img-src' ? ["'self'", "'none'", posters] : ["'self'", "'none'"];
    expect(
      sources.filter((source) => !allowed.includes(source)),
      name,
    ).toEqual([]);
  }
  expect(directives.get('img-src'), 'img-src').toContain(posters);
});

test('The browser refuses nothing on the screens of a member', async ({ page }) => {
  const refused = await watchViolations(page);
  await open(page, '/');
  await expectImagesDrawn(page);
  for (const screen of ['/setup', '/recover#unknown', '/join#dev-member']) await open(page, screen);
  const name = await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3.5', review: 'Seen.' });
  await expect(entries(page)).toHaveCount(1);
  await expectImagesDrawn(page);
  await openViewing(page, lighthouse);
  for (const screen of [
    '/search',
    '/cards',
    '/categories',
    '/members',
    '/about',
    '/devices',
    '/import',
    '/data',
    '/privacy',
  ]) {
    await open(page, screen);
    await page.evaluate(() => document.fonts.ready);
    await expectImagesDrawn(page);
  }
  await page.goto('/members');
  await page.getByRole('link', { name }).click();
  await expect(entries(page)).toHaveCount(1);

  // The file of an import is read by the page itself.
  await importFile(page, diaryCsv([{ name: lighthouse, year: 1998, watched: '2026-02-01', rating: '4' }]));

  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].map((font) => font.status);
  });
  expect(fonts).toContain('loaded');
  expect(fonts).not.toContain('error');
  expect(refused).toEqual([]);
});

test('A poster from TMDB shows', async ({ page }) => {
  const refused = await watchViolations(page);
  const poster = `${posters}/t/p/w342/invented.png`;
  const dot = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpVzgAAAABJRU5ErkJggg==';
  await page.route(`${posters}/**`, (route) =>
    route.fulfill({ contentType: 'image/png', body: Buffer.from(dot, 'base64') }),
  );
  await page.route('**/api/popular', (route) =>
    route.fulfill({ json: { films: [{ id: 900001, title: lighthouse, year: 1998, poster }] } }),
  );
  await join(page);
  await open(page, '/search');
  await expect(popular(page).locator('img')).toHaveAttribute('src', poster);
  await expectImagesDrawn(page);
  expect(refused).toEqual([]);
});

test('Passkeys, copying a link, the data download and installing still work', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const refused = await watchViolations(page);
  await open(page, '/');
  await join(page, ownerInvitationLink);
  const link = await createInvitation(page);
  await page.getByRole('button', { name: 'Copier le lien' }).click();
  await expect(page.getByText('Lien copié.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await openMyData(page);
  expect((await download(page)).name).toMatch(/\.json$/);

  await page.goto('/diary');
  await openAccount(page);
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await page.getByRole('button', { name: "Me connecter avec ma clé d'accès" }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');

  const session = await context.newCDPSession(page);
  const { errors } = await session.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  expect(refused).toEqual([]);
});
