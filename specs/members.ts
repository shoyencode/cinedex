import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

/** Reusable invitation of mode "dev" (DEV_INVITATION), so each test can enrol its own member. */
export const invitationLink = '/join#dev-member';

/** Gives the browser a virtual device that accepts every sign-in request. */
async function addVirtualDevice(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable');
  await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

/** Enrols a new member with a random name, leaves them on their diary and returns the name. */
export async function join(page: Page) {
  await addVirtualDevice(page);
  await page.goto(invitationLink);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rejoindre cinedex');
  const name = `Member ${randomUUID().slice(0, 8)}`;
  await page.getByLabel('Nom affiché').fill(name);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  return name;
}
