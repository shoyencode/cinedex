import { randomUUID } from 'node:crypto';
import type { Page, Request as PageRequest } from '@playwright/test';
import { openAccount } from './account';
import { invitationLink } from './members';
import { expect } from './support';

/** What a virtual device holds, as far as the tests look at it. */
type Passkeys = {
  credentialId: string;
  isResidentCredential: boolean;
  privateKey: string;
  signCount: number;
  rpId?: string;
  userHandle?: string;
}[];
export type Devices = {
  plugNew: () => Promise<string>;
  plugWith: (passkeys: Passkeys) => Promise<void>;
  passkeys: () => Promise<Passkeys>;
};

/**
 * The devices of one browser tab, as virtual authenticators. Only one is plugged in at a time, so that the test
 * knows which device answers: plugging another one is what picking up another phone or computer does.
 */
export async function devicesOf(page: Page): Promise<Devices> {
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable');
  let plugged: string | undefined;

  async function plugNew() {
    if (plugged) await session.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: plugged });
    const added = await session.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    plugged = added.authenticatorId;
    return plugged;
  }

  async function passkeys(): Promise<Passkeys> {
    const authenticatorId = plugged ?? '';
    return (await session.send('WebAuthn.getCredentials', { authenticatorId })).credentials;
  }

  /** A new device that already holds these passkeys, as a synced phone would. */
  async function plugWith(credentials: Passkeys) {
    const authenticatorId = await plugNew();
    for (const credential of credentials) {
      await session.send('WebAuthn.addCredential', { authenticatorId, credential });
    }
  }

  await plugNew();
  return { plugNew, plugWith, passkeys };
}

/** Enrols a new member with a random name on the first device of this tab. */
export async function enrol(page: Page, link = invitationLink) {
  const devices = await devicesOf(page);
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rejoindre cinedex');
  const name = `Member ${randomUUID().slice(0, 8)}`;
  await page.getByLabel('Nom affiché').fill(name);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  return { name, devices };
}

/** The passkeys listed on the devices page, one item each. */
export const passkeyItems = (page: Page) => page.getByRole('list', { name: "Clés d'accès" }).getByRole('listitem');

/** The buttons that remove one passkey. */
export const removeButtons = (page: Page) => passkeyItems(page).getByRole('button', { name: /^Retirer/ });

/** From a signed-in screen, follows the link to the devices page. A confirmation the browser asks is accepted. */
export async function openDevices(page: Page) {
  page.on('dialog', (dialog) => dialog.accept().catch(() => {}));
  await openAccount(page);
  await page.getByRole('link', { name: 'Mes appareils' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes appareils');
}

/** On the devices page: plugs in another device and creates a passkey on it. */
export async function addDevice(page: Page, devices: Devices) {
  // Waits for the list: counted while it loads, it would be empty.
  await expect(passkeyItems(page).first()).toBeVisible();
  const before = await passkeyItems(page).count();
  await devices.plugNew();
  await page.getByRole('button', { name: "Ajouter une clé d'accès" }).click();
  await expect(passkeyItems(page)).toHaveCount(before + 1);
}

export async function signOut(page: Page) {
  await page.goto('/diary');
  await openAccount(page);
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expectSignedOut(page);
}

export async function signIn(page: Page) {
  await page.getByRole('button', { name: "Me connecter avec ma clé d'accès" }).click();
}

export async function expectSignedOut(page: Page) {
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();
}

/** As the owner, on the devices page: creates the recovery link of a member and returns it. */
export async function createRecoveryLink(owner: Page, member: string) {
  const field = owner.getByLabel('Lien de récupération');
  const previous = (await field.isVisible()) ? await field.inputValue() : '';
  await owner.getByRole('button', { name: new RegExp(`récupération.*${member}`, 'i') }).click();
  await expect(field).toHaveValue(/\/[\w-]+#.+/);
  await expect(field).not.toHaveValue(previous);
  return field.inputValue();
}

/** Opens a link as a person who taps it does: a fresh page, even when only what follows "#" differs. */
async function openLink(page: Page, link: string) {
  await page.goto('about:blank');
  await page.goto(link);
}

/** Uses a recovery link on the device plugged in this tab, and waits until the member is signed in. */
export async function recover(page: Page, link: string) {
  await openLink(page, link);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Récupérer mon compte');
  await page.getByRole('button', { name: "Créer une nouvelle clé d'accès" }).click();
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Récupérer mon compte');
}

export async function expectDeadLink(page: Page, link: string) {
  await openLink(page, link);
  await expect(page.getByRole('alert')).toContainText("Ce lien n'est plus valable");
  await expect(page.getByRole('button', { name: "Créer une nouvelle clé d'accès" })).toHaveCount(0);
}

/**
 * Catches what the interface sends when `action` changes something, before the server gets it, so that the test can
 * send it again as somebody else.
 */
export async function interceptWrite(page: Page, action: () => Promise<void>) {
  let caught: PageRequest | undefined;
  await page.route('**/api/**', (route) => {
    // fallback, not continue: a test with a server of its own answers from a route of the context.
    if (route.request().method() === 'GET') return route.fallback();
    caught ??= route.request();
    return route.abort();
  });
  await action();
  await expect.poll(() => caught?.url(), 'a request that changes something').toBeTruthy();
  await page.unroute('**/api/**');
  const request = caught as PageRequest;
  return { url: request.url(), method: request.method(), body: request.postData() };
}

/** Sends a caught request from the browser of `page`, with its own cookies, and returns the status. */
export function replay(page: Page, write: Awaited<ReturnType<typeof interceptWrite>>) {
  return page.evaluate(async ({ url, method, body }) => {
    const response = await fetch(url, { method, body, headers: { 'content-type': 'application/json' } });
    return response.status;
  }, write);
}
