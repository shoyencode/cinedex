import { createHash, randomUUID } from 'node:crypto';
import type { Browser } from '@playwright/test';
import { openAccount } from './account';
import {
  createRecoveryLink,
  devicesOf,
  enrol,
  expectDeadLink,
  expectSignedOut,
  interceptWrite,
  openDevices,
  passkeyItems,
  recover,
  replay,
  signIn,
  signOut,
} from './devices';
import { ownerInvitationLink } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, expect, test } from './support';

const minute = 60 * 1000;
const week = 7 * 24 * 60 * minute;

async function otherPerson(browser: Browser) {
  return (await browser.newContext()).newPage();
}

test('A member who lost a phone recovers with a link from the owner, and every open session ends', async ({
  page: owner,
  browser,
}) => {
  const lost = await otherPerson(browser);
  const member = await enrol(lost);
  const oldPasskeys = await member.devices.passkeys();
  // A second session of the same member, on a computer.
  const computer = await otherPerson(browser);
  const computerDevices = await devicesOf(computer);
  await computerDevices.plugWith(oldPasskeys);
  await computer.goto('/');
  await signIn(computer);
  await expect(computer.getByRole('heading', { level: 1 })).toHaveText('Mon journal');

  await enrol(owner, ownerInvitationLink);
  await openDevices(owner);
  const link = await createRecoveryLink(owner, member.name);

  const phone = await otherPerson(browser);
  await devicesOf(phone);
  await recover(phone, link);
  for (const session of [lost, computer]) {
    await session.goto('/diary');
    await expectSignedOut(session);
  }
  // The new phone is signed in to the account of the member, not to a new one.
  await phone.goto('/diary');
  await openAccount(phone);
  await expect(phone.getByText(member.name)).toBeVisible();
  // The owner stays signed in.
  await owner.reload();
  await expect(owner.getByRole('heading', { level: 1 })).toHaveText('Mes appareils');
  for (const other of [lost, computer, phone]) await other.context().close();
});

test('After a recovery the member is offered to remove the old passkeys', async ({ page: owner, browser }) => {
  const lost = await otherPerson(browser);
  const member = await enrol(lost);
  const oldPasskeys = await member.devices.passkeys();
  await enrol(owner, ownerInvitationLink);
  await openDevices(owner);
  const link = await createRecoveryLink(owner, member.name);

  const phone = await otherPerson(browser);
  phone.on('dialog', (dialog) => dialog.accept().catch(() => {}));
  const devices = await devicesOf(phone);
  await recover(phone, link);
  const newPasskeys = await devices.passkeys();
  await phone.getByRole('button', { name: "Retirer les anciennes clés d'accès" }).click();
  await expect(phone.getByRole('button', { name: "Retirer les anciennes clés d'accès" })).toHaveCount(0);
  await openDevices(phone);
  await expect(passkeyItems(phone)).toHaveCount(1);

  await signOut(phone);
  await devices.plugWith(oldPasskeys);
  await signIn(phone);
  await expect(phone.getByRole('alert')).toContainText("n'a pas été acceptée");
  await devices.plugWith(newPasskeys);
  await signIn(phone);
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  await lost.context().close();
  await phone.context().close();
});

test('A recovery link works only once', async ({ page: owner, browser }) => {
  const lost = await otherPerson(browser);
  const member = await enrol(lost);
  await enrol(owner, ownerInvitationLink);
  await openDevices(owner);
  const link = await createRecoveryLink(owner, member.name);

  const phone = await otherPerson(browser);
  await devicesOf(phone);
  await recover(phone, link);
  const stranger = await otherPerson(browser);
  await devicesOf(stranger);
  await expectDeadLink(stranger, link);
  for (const other of [lost, phone, stranger]) await other.context().close();
});

test('A recovery link is valid 7 days', async ({ page: owner, browser }) => {
  const server = await privateServer();
  await server.serve(owner.context());
  const lost = await otherPerson(browser);
  await server.serve(lost.context());
  const member = await enrol(lost);
  await enrol(owner, ownerInvitationLink);
  await openDevices(owner);
  const phone = await otherPerson(browser);
  await server.serve(phone.context());
  await devicesOf(phone);

  const late = await createRecoveryLink(owner, member.name);
  await server.ageRecoveryLinks(week + minute);
  await expectDeadLink(phone, late);

  const inTime = await createRecoveryLink(owner, member.name);
  await server.ageRecoveryLinks(week - minute);
  await recover(phone, inTime);
  await lost.context().close();
  await phone.context().close();
});

test('Only the owner can create a recovery link', async ({ page: owner, browser }) => {
  const friend = await otherPerson(browser);
  const member = await enrol(friend);
  await openDevices(friend);
  await expect(friend.getByRole('button', { name: /récupération/i })).toHaveCount(0);

  await enrol(owner, ownerInvitationLink);
  await openDevices(owner);
  const creation = await interceptWrite(owner, () =>
    owner.getByRole('button', { name: new RegExp(`récupération.*${member.name}`, 'i') }).click(),
  );
  expect(await replay(friend, creation), 'sent by a member').toBeGreaterThanOrEqual(400);
  expect(await replay(owner, creation), 'sent by the owner').toBeLessThan(300);
  await friend.context().close();
});

test('The recovery page is accessible', async ({ page: owner, browser }) => {
  const lost = await otherPerson(browser);
  const member = await enrol(lost);
  await enrol(owner, ownerInvitationLink);
  await openDevices(owner);
  const link = await createRecoveryLink(owner, member.name);

  const phone = await otherPerson(browser);
  await phone.goto(link);
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Récupérer mon compte');
  await expect(phone.getByRole('button', { name: "Créer une nouvelle clé d'accès" })).toBeVisible();
  await checkAccessibility(phone);
  await lost.context().close();
  await phone.context().close();
});

test('A new owner code gives the owner back their account, once', async ({ page, browser }) => {
  const server = await privateServer();
  const firstCode = `first-invented-code-${randomUUID()}`;
  const newCode = `new-invented-code-${randomUUID()}`;
  const name = 'Invented Owner';

  async function typeCode(code: string) {
    const visitor = await otherPerson(browser);
    await server.serve(visitor.context());
    const devices = await devicesOf(visitor);
    await visitor.goto('/setup');
    await visitor.getByLabel('Code propriétaire').fill(code);
    await visitor.getByLabel('Nom affiché').fill(name);
    await visitor.getByRole('button', { name: /^(Créer|Récupérer)/ }).click();
    return { visitor, devices };
  }

  await server.setOwnerCode(firstCode);
  const first = await typeCode(firstCode);
  await expect(first.visitor.getByRole('heading', { level: 1 })).toHaveText('Mon journal');

  // The owner lost that device, and sets a new code in the dashboard.
  await server.setOwnerCode(newCode);
  const back = await typeCode(newCode);
  await expect(back.visitor.getByRole('heading', { level: 1 })).toHaveText('Mon journal');
  await openDevices(back.visitor);
  // The same account, with one more passkey: no second owner.
  await expect(passkeyItems(back.visitor)).toHaveCount(2);
  expect(await server.rows('SELECT display_name FROM members')).toEqual([{ display_name: name }]);
  const hash = createHash('sha256').update(newCode).digest('base64url');
  expect(await server.rows('SELECT kind, member_id FROM invitations WHERE token_hash = ?', hash)).toEqual([
    { kind: 'owner', member_id: null },
  ]);

  const again = await typeCode(newCode);
  await expect(again.visitor.getByRole('alert')).toBeVisible();
  expect(await again.devices.passkeys(), 'passkeys created the second time').toHaveLength(0);
  await page.close();
});
