import type { Page } from '@playwright/test';
import { openAccount } from './account';
import { createInvitation, invitationLink, join, ownerInvitationLink } from './members';
import { checkAccessibility, cutData, expect, holdData, test } from './support';

/** The home page is the sign-in page of a visitor: it keeps the name of the project as its main heading. */
async function expectSignInPage(page: Page) {
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();
}

test('A person with an invitation link joins and reaches their empty diary', async ({ page }) => {
  await join(page);
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});

test('A visitor who opens the diary is sent to sign-in and told how to get an invitation', async ({ page }) => {
  await page.goto('/diary');
  await expectSignInPage(page);
  await expect(page.getByText(/demandez une invitation/i)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mon journal' })).toHaveCount(0);
});

test('The sign-in page is accessible', async ({ page }) => {
  await page.goto('/');
  await expectSignInPage(page);
  await checkAccessibility(page);
});

test('The join page is accessible', async ({ page }) => {
  await page.goto(invitationLink);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rejoindre cinedex');
  await expect(page.getByLabel('Nom affiché')).toBeVisible();
  await checkAccessibility(page);
});

test('A member who signs out can sign in again with their passkey', async ({ page }) => {
  const name = await join(page);
  await openAccount(page);
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expectSignInPage(page);
  await page.goto('/diary');
  await expectSignInPage(page);

  await page.getByRole('button', { name: "Me connecter avec ma clé d'accès" }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  await openAccount(page);
  await expect(page.getByText(name)).toBeVisible();
});

test('The owner creates an invitation link and a friend joins with it', async ({ page, browser }) => {
  await join(page, ownerInvitationLink);
  const link = await createInvitation(page);

  const friend = await (await browser.newContext()).newPage();
  const addresses: string[] = [];
  friend.on('request', (request) => addresses.push(request.url()));
  await join(friend, link);
  const token = new URL(link).hash.slice(1);
  expect(
    addresses.filter((address) => address.includes(token)),
    'addresses that carry the token',
  ).toEqual([]);
  // Only the owner invites.
  await openAccount(friend);
  await expect(friend.getByRole('button', { name: "Créer un lien d'invitation" })).toHaveCount(0);
  await friend.context().close();
});

test('An invitation link that has been used no longer works', async ({ page, browser }) => {
  await join(page, ownerInvitationLink);
  const link = await createInvitation(page);
  const first = await (await browser.newContext()).newPage();
  await join(first, link);
  await first.context().close();

  const second = await (await browser.newContext()).newPage();
  await second.goto(link);
  await expect(second.getByRole('alert')).toContainText("Ce lien n'est plus valable");
  await expect(second.getByLabel('Nom affiché')).toHaveCount(0);
  await second.context().close();
});

test('The setup page refuses every code while the owner code is not set', async ({ page }) => {
  await page.goto('/setup');
  await page.getByLabel('Code propriétaire').fill('a-code-that-is-long-enough-to-try');
  await page.getByLabel('Nom affiché').fill('Nobody');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('alert')).toContainText("n'est pas configurée");
});

test('The join page says what other members will see before the account is created', async ({ page }) => {
  await page.goto(invitationLink);
  await expect(page.getByText(/les autres membres verront.*vos notes et vos critiques/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Créer mon compte' })).toBeVisible();
});

test('A browser that cannot create a passkey is told to open the link in Safari or Chrome', async ({ page }) => {
  // As in the browser built into some messaging applications.
  await page.addInitScript(() => Reflect.deleteProperty(window, 'PublicKeyCredential'));
  await page.goto(invitationLink);
  await expect(page.getByRole('alert')).toContainText('Safari ou Chrome');
  await expect(page.getByRole('button', { name: 'Copier le lien' })).toBeVisible();
});

test('A diary that cannot be loaded says so and can be tried again', async ({ page }) => {
  await join(page);
  await cutData(page);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);

  await page.unrouteAll();
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});

test('A passkey that fails to be created is explained, with the link to copy', async ({ page }) => {
  // As where the browser has passkeys, but refuses to create one.
  await page.addInitScript(() => {
    navigator.credentials.create = () => Promise.reject(new DOMException('refused', 'NotAllowedError'));
  });
  await page.goto(invitationLink);
  await expect(page.getByLabel('Nom affiché')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByLabel('Nom affiché').fill('Nobody');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('alert')).toContainText('Safari ou Chrome');
  await expect(page.getByRole('button', { name: 'Copier le lien' })).toBeVisible();
});

test('The empty diary page is accessible', async ({ page }) => {
  await join(page);
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
  await checkAccessibility(page);
});

test('A diary that is loading says so', async ({ page }) => {
  await join(page);
  const release = await holdData(page);
  await page.reload();
  // The shell of the application has its own loading message, and no heading: wait for the diary itself.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  await expect(page.getByRole('status').filter({ hasText: /chargement/i })).toBeVisible();

  release();
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();
});
