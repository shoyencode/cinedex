import type { Page } from '@playwright/test';
import { lighthouse, logViewing, results } from './films';
import { join } from './members';
import { expect, test } from './support';

const background = '#0b0a0c';
const amber = '#f5b83d';

type Icon = { src: string; sizes?: string; type?: string; purpose?: string };

async function manifest(page: Page) {
  await page.goto('/');
  const link = page.locator('link[rel="manifest"]');
  await expect(link).toHaveCount(1);
  const response = await page.request.get((await link.getAttribute('href')) ?? '');
  expect(response.ok()).toBe(true);
  return response.json();
}

async function icons(page: Page) {
  const list: Icon[] = (await manifest(page)).icons ?? [];
  const find = (size: number, purpose: string) => {
    const icon = list.find(
      (one) => one.sizes === `${size}x${size}` && (one.purpose ?? 'any').split(' ').includes(purpose),
    );
    expect(icon, `${purpose} icon of ${size} px`).toBeDefined();
    return icon as Icon;
  };
  return { small: find(192, 'any'), large: find(512, 'any'), maskable: find(512, 'maskable') };
}

/** The image as the browser draws it: its size, and the colours at its corner, inside and outside the safe zone. */
async function picture(page: Page, address: string) {
  const response = await page.request.get(address);
  expect(response.ok(), address).toBe(true);
  const type = response.headers()['content-type'] ?? '';
  expect(type, address).toMatch(/^image\//);
  const data = `data:${type};base64,${(await response.body()).toString('base64')}`;
  const drawn = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    const canvas = document.createElement('canvas');
    // A drawing without pixels of its own is looked at large enough to hold its colours.
    const side = Math.max(width, 192);
    canvas.width = canvas.height = side;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    context.drawImage(image, 0, 0, side, side);
    const pixels = context.getImageData(0, 0, side, side).data;
    const inside = new Set<string>();
    const outside = new Set<string>();
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const at = (y * side + x) * 4;
        const colour = `#${[0, 1, 2].map((i) => pixels[at + i]?.toString(16).padStart(2, '0')).join('')}`;
        // The safe zone of a maskable icon: a centred circle whose radius is 40% of the side.
        const safe = Math.hypot(x + 0.5 - side / 2, y + 0.5 - side / 2) <= side * 0.4;
        (safe ? inside : outside).add(pixels[at + 3] === 255 ? colour : 'transparent');
      }
    }
    return { width, height, inside: [...inside], outside: [...outside] };
  }, data);
  return { type, ...drawn };
}

test('The application describes itself to a phone that installs it', async ({ page }) => {
  expect(await manifest(page)).toMatchObject({
    name: 'cinedex',
    lang: 'fr',
    start_url: '/',
    display: 'standalone',
    background_color: background,
    theme_color: background,
  });
});

test('The icons of the installed application have the sizes they announce', async ({ page }) => {
  for (const icon of Object.values(await icons(page))) {
    const { type, width, height } = await picture(page, icon.src);
    expect(type, icon.src).toBe('image/png');
    expect(`${width}x${height}`, icon.src).toBe(icon.sizes);
  }
});

test('The mark of the maskable icon stays in the safe zone', async ({ page }) => {
  const { maskable } = await icons(page);
  const { inside, outside } = await picture(page, maskable.src);
  expect(outside).toEqual([background]);
  expect(inside).toContain(amber);
});

test('An iPhone gets an icon of its own', async ({ page }) => {
  await page.goto('/');
  const link = page.locator('link[rel="apple-touch-icon"]');
  await expect(link).toHaveCount(1);
  const { type, width, height, inside, outside } = await picture(page, (await link.getAttribute('href')) ?? '');
  expect([type, width, height]).toEqual(['image/png', 180, 180]);
  // An iPhone paints what is transparent in black.
  expect([...inside, ...outside]).not.toContain('transparent');
});

test('Every icon is an amber mark on the dark background', async ({ page }) => {
  await page.goto('/');
  const tab = await page.locator('link[rel="icon"]').getAttribute('href');
  const touch = page.locator('link[rel="apple-touch-icon"]');
  await expect(touch).toHaveCount(1);
  const phone = await touch.getAttribute('href');
  const addresses = [tab, phone, ...Object.values(await icons(page)).map((icon) => icon.src)];
  for (const address of addresses) {
    const { inside, outside } = await picture(page, address ?? '');
    expect([...inside, ...outside], address ?? '').toEqual(expect.arrayContaining([background, amber]));
  }
});

test('Every screen of a member has a link that leads elsewhere', async ({ page }) => {
  await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3' });
  const edit = await page.getByRole('link', { name: /Modifier/ }).getAttribute('href');
  await page.goto('/members');
  const profile = await page.getByRole('main').locator('a[href^="/members/"]').first().getAttribute('href');
  await page.goto('/search');
  await page.getByLabel('Titre du film').fill(lighthouse);
  await page.getByLabel('Titre du film').press('Enter');
  // Among the results only: other lists of films may be on this screen.
  const add = await results(page)
    .getByRole('link', { name: /Ajouter au journal/ })
    .first()
    .getAttribute('href');

  const screens = ['/diary', '/search', '/members', '/about', '/devices', '/data', '/privacy', '/join#dev-member'];
  for (const screen of [...screens, edit, profile, add]) {
    await page.goto(screen ?? '');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const elsewhere = `a[href^="/"]:not([href="${new URL(page.url()).pathname}"]):visible`;
    await expect(page.locator(elsewhere).first(), screen ?? '').toBeVisible();
  }
});

test('The screens of a link to join lead back to signing in', async ({ page }) => {
  for (const screen of ['/join#dev-member', '/join#used-or-expired', '/recover#used-or-expired']) {
    await page.goto(screen);
    if (screen.endsWith('expired')) await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('link', { name: 'Se connecter' }).click();
    await expect(page.getByRole('heading', { name: 'Se connecter' })).toBeVisible();
  }
});

test('The owner setup and account recovery screens lead back to signing in', async ({ page }) => {
  // As if the recovery link were still good: only its screen is looked at.
  await page.route('**/api/auth/recovery', (route) => route.fulfill({ json: {} }));
  for (const screen of ['/setup', '/recover#still-good']) {
    await page.goto(screen);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Se connecter' }).click({ timeout: 2_000 });
    await expect(page.getByRole('heading', { name: 'Se connecter' })).toBeVisible();
  }
});
