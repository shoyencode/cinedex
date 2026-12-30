import type { Page } from '@playwright/test';
import { openAccount, otherPerson } from './account';
import { createInvitation, join, ownerInvitationLink } from './members';
import { checkAccessibility, expect, test } from './support';

const title = 'Mon compte';
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const way = (page: Page) => page.getByRole('link', { name: title, exact: true });
const createButton = (page: Page) => page.getByRole('button', { name: "Créer un lien d'invitation" });

/** The link to the account screen. It is drawn with the screen around it: no need to wait long for it. */
async function expectWay(page: Page) {
  await expect(way(page)).toHaveAttribute('href', '/account', { timeout: 200 });
}

/** From the diary or the members screen: follows « Mon compte » to the screen of the account. */
async function openScreen(page: Page) {
  await expectWay(page);
  await way(page).click();
  await expect(heading(page)).toHaveText(title);
}

test('One screen holds the name, the account screens and the way out', async ({ page }) => {
  const name = await join(page);
  await openScreen(page);
  await expect(page).toHaveTitle(`${title} · cinedex`);

  const screen = page.getByRole('main');
  await expect(screen.getByText(name, { exact: true })).toBeVisible();
  for (const link of [
    'Mes catégories',
    'Mes appareils',
    'Importer depuis Letterboxd',
    'Mes données',
    'Confidentialité',
    'À propos',
  ]) {
    await expect(screen.getByRole('link', { name: link, exact: true })).toBeVisible();
  }
  await expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
});

test('Only the owner finds the invitation on the account screen, and can copy its link', async ({
  page,
  context,
  browser,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await join(page, ownerInvitationLink);
  await openScreen(page);
  const link = await createInvitation(page);
  await page.getByRole('main').getByRole('button', { name: 'Copier le lien' }).click();
  await expect(page.getByText('Lien copié.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  const friend = await otherPerson(browser);
  await join(friend, link);
  await openScreen(friend);
  await expect(createButton(friend)).toHaveCount(0);
  await friend.context().close();
});

test('The server refuses an invitation to a member who is not the owner', async ({ page }) => {
  await join(page);
  const status = await page.evaluate(async () => {
    const headers = { 'content-type': 'application/json' };
    return (await fetch('/api/auth/invitations', { method: 'POST', headers })).status;
  });
  expect(status).toBe(403);
});

test('The side menu fits a short PC window and leaves the account to its screen', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await join(page, ownerInvitationLink);
  await expectWay(page);

  const menuFits = async () => {
    for (const name of ['Ajouter un film', 'Journal', 'Mes cartes', 'Membres', title]) {
      await expect(page.getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
    // Nothing beside the screen itself has to be scrolled.
    const scrolling = await page.evaluate(
      () =>
        [...document.querySelectorAll('body *')].filter(
          (element) =>
            !element.closest('main') &&
            element.scrollHeight > element.clientHeight + 1 &&
            /auto|scroll/.test(getComputedStyle(element).overflowY),
        ).length,
    );
    expect(scrolling).toBe(0);
  };
  await menuFits();
  for (const name of ['Mes catégories', 'Mes appareils', 'Importer depuis Letterboxd', 'Mes données']) {
    await expect(page.getByRole('link', { name })).toHaveCount(0);
  }
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toHaveCount(0);
  await expect(createButton(page)).toHaveCount(0);

  await openScreen(page);
  await expect(way(page)).toHaveAttribute('aria-current', 'page');
  await createInvitation(page);
  await menuFits();
});

test('On a phone, the account button opens the account screen, and going back works', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await join(page);
  // Gone as soon as the document is loaded again.
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));

  await openScreen(page);
  await expect(page.getByRole('main')).toBeFocused();
  await page.goBack();
  await expect(heading(page)).toHaveText('Mon journal');
  await expect(page.getByRole('link', { name: 'Mes appareils' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Membres', exact: true }).click();
  await expect(heading(page)).toHaveText('Membres');
  await openScreen(page);
  await page.goBack();
  await expect(heading(page)).toHaveText('Membres');
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
});

test('The old address of the account opens the account screen', async ({ page }) => {
  await join(page);
  await page.goto('/diary#account');
  await expect(heading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/account$/, { timeout: 500 });
  await expect(heading(page)).toHaveText(title);
});

test('The addresses of the account screens still open them', async ({ page }) => {
  await join(page);
  // The account is there to be reached, wherever it sits.
  await openAccount(page);
  for (const [address, name] of [
    ['/categories', 'Mes catégories'],
    ['/devices', 'Mes appareils'],
    ['/import', 'Importer depuis Letterboxd'],
    ['/data', 'Mes données'],
    ['/privacy', 'Confidentialité'],
    ['/about', 'À propos'],
  ] as const) {
    await page.goto(address);
    await expect(heading(page)).toHaveText(name);
  }
});

test('The account screen is accessible, with an invitation link on it', async ({ page }) => {
  await join(page, ownerInvitationLink);
  await openScreen(page);
  await createInvitation(page);
  await checkAccessibility(page);
});
