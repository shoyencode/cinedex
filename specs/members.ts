import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

/** Reusable invitation of mode "dev" (DEV_INVITATION), so each test can enrol its own member. */
export const invitationLink = '/join#dev-member';

/** Gives the browser a virtual device that accepts every sign-in request, and returns how to list its passkeys. */
async function addVirtualDevice(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable');
  const { authenticatorId } = await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return async () => (await session.send('WebAuthn.getCredentials', { authenticatorId })).credentials;
}

/** Enrols a new member with a random name, leaves them on their diary and returns the name. */
export async function join(page: Page) {
  const passkeys = await addVirtualDevice(page);
  await page.goto(invitationLink);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rejoindre cinedex');
  const name = `Member ${randomUUID().slice(0, 8)}`;
  await page.getByLabel('Nom affiché').fill(name);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  expect(await passkeys(), 'passkeys created').toHaveLength(1);
  return name;
}
