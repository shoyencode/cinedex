import type { Page } from '@playwright/test';
import { invitationLink, join } from './members';
import { checkAccessibility, expect, test } from './support';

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
