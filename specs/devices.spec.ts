import type { Browser, Page } from '@playwright/test';
import {
  addDevice,
  enrol,
  expectSignedOut,
  interceptWrite,
  openDevices,
  passkeyItems,
  removeButtons,
  replay,
  signIn,
  signOut,
} from './devices';
import { ownerInvitationLink } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, expect, test } from './support';

// Noon, so that the day is the same in every time zone.
const march = Date.parse('2026-03-05T12:00:00Z');
const may = Date.parse('2026-05-20T12:00:00Z');
const june = Date.parse('2026-06-02T12:00:00Z');
const marchDay = /\b0?5 mars 2026|05\/03\/2026/;
const mayDay = /20 mai 2026|20\/05\/2026/;
const juneDay = /\b0?2 juin 2026|02\/06\/2026/;

async function otherPerson(browser: Browser) {
  return (await browser.newContext()).newPage();
}

/** A member who joined on 5 March and added a second device on 20 May, on a server of their own. */
async function memberWithTwoDevices(page: Page) {
  const server = await privateServer();
  await server.serve(page.context());
  const member = await enrol(page);
  await server.datePasskey(march);
  const first = await member.devices.passkeys();
  await openDevices(page);
  await addDevice(page, member.devices);
  await server.datePasskey(may);
  const second = await member.devices.passkeys();
  await page.reload();
  return { server, ...member, first, second };
}

test('A member adds a passkey and sees each passkey with the date it was created', async ({ page }) => {
  const { second } = await memberWithTwoDevices(page);
  expect(second, 'passkeys on the second device').toHaveLength(1);
  await page.reload();
  await expect(passkeyItems(page)).toHaveCount(2);
  await expect(passkeyItems(page).filter({ hasText: marchDay })).toHaveCount(1);
  await expect(passkeyItems(page).filter({ hasText: mayDay })).toHaveCount(1);

  // The new passkey signs in to the same account.
  await signOut(page);
  await signIn(page);
  await openDevices(page);
  await expect(passkeyItems(page)).toHaveCount(2);
});

test('A member removes a passkey, which can no longer be used to sign in', async ({ page }) => {
  const { devices, first, second } = await memberWithTwoDevices(page);
  await passkeyItems(page)
    .filter({ hasText: marchDay })
    .getByRole('button', { name: /^Retirer/ })
    .click();
  await expect(passkeyItems(page)).toHaveCount(1);
  await expect(passkeyItems(page)).toContainText(mayDay);

  await signOut(page);
  await devices.plugWith(first);
  await signIn(page);
  await expect(page.getByRole('alert')).toContainText("n'a pas été acceptée");
  await expectSignedOut(page);

  await devices.plugWith(second);
  await signIn(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
});

test('A member can never remove their last passkey, even from a page left open', async ({ page }) => {
  const { devices } = await enrol(page);
  await openDevices(page);
  await expect(passkeyItems(page)).toHaveCount(1);
  await expect(removeButtons(page).and(page.locator(':enabled'))).toHaveCount(0);
  await addDevice(page, devices);

  // A second tab still shows both passkeys, after the first one removed one of them.
  const stale = await page.context().newPage();
  await stale.goto(page.url());
  stale.on('dialog', (dialog) => dialog.accept().catch(() => {}));
  await expect(passkeyItems(stale)).toHaveCount(2);
  await removeButtons(page).first().click();
  await expect(passkeyItems(page)).toHaveCount(1);
  await removeButtons(stale).nth(1).click();
  await expect(stale.getByRole('alert')).toBeVisible();

  await page.reload();
  await expect(passkeyItems(page)).toHaveCount(1);
});

test("A member cannot see or remove another member's passkeys", async ({ page, browser }) => {
  const { server, devices } = await memberWithTwoDevices(page);
  const other = await otherPerson(browser);
  await server.serve(other.context());
  await enrol(other);
  await server.datePasskey(june);
  await openDevices(other);
  await expect(passkeyItems(other)).toHaveCount(1);
  await expect(passkeyItems(other)).toContainText(juneDay);

  // The other member sends the very request that removes one of the first member's passkeys.
  const removal = await interceptWrite(page, () =>
    passkeyItems(page)
      .filter({ hasText: marchDay })
      .getByRole('button', { name: /^Retirer/ })
      .click(),
  );
  await replay(other, removal);
  await page.reload();
  await expect(passkeyItems(page)).toHaveCount(2);
  await expect(passkeyItems(page).filter({ hasText: marchDay })).toHaveCount(1);
  await signOut(page);
  await signIn(page);
  await openDevices(page);
  expect(await devices.passkeys()).toHaveLength(1);

  // The same request sent by its author does remove it: the refusal above was not an accident.
  expect(await replay(page, removal)).toBeLessThan(300);
  await page.reload();
  await expect(passkeyItems(page)).toHaveCount(1);
  await other.context().close();
});

test('The devices page is accessible', async ({ page }) => {
  const { devices } = await enrol(page, ownerInvitationLink);
  await openDevices(page);
  await page.waitForTimeout(1000); // Keys are named by the second: two in the same one would share a name.
  await addDevice(page, devices);
  await checkAccessibility(page);
});

test('The devices page says when it is loading', async ({ page }) => {
  await enrol(page);
  await openDevices(page);
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Only who is signed in still answers, wherever the passkeys are asked for.
  await page.route('**/api/**', async (route) => {
    if (!route.request().url().endsWith('/api/me')) await released;
    await route.continue();
  });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes appareils');
  await expect(page.getByRole('status').filter({ hasText: /chargement/i })).toBeVisible();

  release();
  await expect(passkeyItems(page)).toHaveCount(1);
});

test('A devices page that cannot be loaded says so and can be tried again', async ({ page }) => {
  await enrol(page);
  await openDevices(page);
  await page.route('**/api/**', (route) =>
    route.request().url().endsWith('/api/me') ? route.continue() : route.abort(),
  );
  await page.reload();
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);

  await page.unrouteAll();
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(passkeyItems(page)).toHaveCount(1);
});

test('With no other member yet, the devices page of the owner says there is nobody to recover', async ({ page }) => {
  const server = await privateServer();
  await server.serve(page.context());
  await enrol(page, ownerInvitationLink);
  await openDevices(page);
  await expect(page.getByText(/aucun autre membre/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /récupération/i })).toHaveCount(0);
});
