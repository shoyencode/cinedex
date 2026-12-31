import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { openAccount } from './account';

/** Reusable invitation of mode "dev" (DEV_INVITATION), so each test can enrol its own member. */
export const invitationLink = '/join#dev-member';

/** Reusable invitation of mode "dev" (DEV_OWNER_INVITATION), for a test that needs the owner. */
export const ownerInvitationLink = '/join#dev-owner';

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
export async function join(page: Page, link = invitationLink) {
  const passkeys = await addVirtualDevice(page);
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rejoindre cinedex');
  const name = `Member ${randomUUID().slice(0, 8)}`;
  await page.getByLabel('Nom affiché').fill(name);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  expect(await passkeys(), 'passkeys created').toHaveLength(1);
  return name;
}

/** As the signed-in owner, on their diary: creates an invitation link and returns it. */
export async function createInvitation(owner: Page) {
  await openAccount(owner);
  await owner.getByRole('button', { name: "Créer un lien d'invitation" }).click();
  const field = owner.getByLabel("Lien d'invitation");
  await expect(field).toHaveValue(/\/join#.+/);
  return field.inputValue();
}
