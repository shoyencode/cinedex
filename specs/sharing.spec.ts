import type { Browser, Page } from '@playwright/test';
import { openAccount, otherPerson } from './account';
import {
  categories,
  category,
  createCategory,
  deleteCategory,
  editForm,
  expectScore,
  fillCategory,
  openCategories,
  openCategory,
  save,
  score,
} from './categories';
import { lighthouse, openNewViewing } from './films';
import { join } from './members';
import {
  addShared,
  alreadyThere,
  confirmButton,
  expectProposals,
  item,
  linkTo,
  openLink,
  openSharing,
  proposed,
  reopenCategories,
  type Shared,
  shareCategories,
  shared,
  shareField,
  shareForm,
  shareTitle,
} from './sharing';
import { checkAccessibility, cutData, expect, holdData, test } from './support';

/** A second member, on their categories page. */
async function friendOf(browser: Browser) {
  const friend = await otherPerson(browser);
  await join(friend);
  await openCategories(friend);
  return friend;
}

async function onCategories(page: Page) {
  const name = await join(page);
  await openCategories(page);
  return name;
}

const none = (page: Page) => expect(page.getByText(/aucune catégorie/i)).toBeVisible();

test('A member chooses some of their categories and gets a link to copy', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await onCategories(page);
  for (const name of ['Scénario', 'Image', 'Musique', 'Ancienne']) await createCategory(page, name);
  await deleteCategory(page, 'Ancienne');
  await expect(categories(page)).toHaveCount(3);

  await openSharing(page);
  // A deleted category is not offered.
  await expect(shareForm(page).getByRole('checkbox')).toHaveCount(3);
  await expect(shareField(page)).toHaveCount(0);
  await checkAccessibility(page);
  await page.reload();

  const link = await shareCategories(page, ['Scénario', 'Musique']);
  expect(link).toMatch(/^http:\/\/localhost:4173\/shared-categories#[\w-]+$/);
  await page.getByRole('button', { name: 'Copier le lien' }).click();
  await expect(page.getByText('Lien copié.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await checkAccessibility(page);
});

test('A share link holds the names and genres of the chosen categories and nothing else', async ({ page }) => {
  await onCategories(page);
  await createCategory(page, 'Scénario');
  await createCategory(page, 'Frissons', ['Horreur']);
  await createCategory(page, 'Gardée pour moi');
  await openNewViewing(page, lighthouse);
  await score(page, 'Scénario', 4);
  await save(page);
  await openCategories(page);

  const link = new URL(await shareCategories(page, ['Scénario', 'Frissons']));
  expect(link.pathname + link.search).toBe('/shared-categories');
  const data = JSON.parse(Buffer.from(link.hash.slice(1), 'base64url').toString('utf8'));
  expect(data).toEqual([
    ['Scénario', null],
    ['Frissons', [27]],
  ]);
});

test('A member who opens a share link chooses what to add, and nothing is added before', async ({ page, browser }) => {
  await onCategories(page);
  await createCategory(page, 'Scénario');
  await createCategory(page, 'Frissons', ['Horreur', 'Comédie']);
  await createCategory(page, 'Image');
  const link = await shareCategories(page, ['Scénario', 'Frissons', 'Image']);

  const friend = await friendOf(browser);
  await openLink(friend, link);
  await expect(shared(friend)).toHaveCount(3);
  await expect(item(shared(friend), 'Scénario')).toContainText('Tous les genres');
  for (const genre of ['Horreur', 'Comédie']) await expect(item(shared(friend), 'Frissons')).toContainText(genre);
  await checkAccessibility(friend);
  await reopenCategories(friend);
  await none(friend);

  await openLink(friend, link);
  await addShared(friend, ['Scénario', 'Frissons']);
  await friend.reload();
  await expect(categories(friend)).toHaveCount(2);
  await expect(item(categories(friend), 'Scénario')).toContainText('Tous les genres');
  for (const genre of ['Horreur', 'Comédie']) await expect(item(categories(friend), 'Frissons')).toContainText(genre);
  await friend.context().close();
});

test('A signed-out member who opens a share link reaches it after signing in', async ({ page }) => {
  await join(page);
  await openAccount(page);
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();

  await page.goto('about:blank');
  await page.goto(linkTo([['Scénario', null]] satisfies Shared[]));
  await expect(page.getByRole('heading', { level: 2, name: 'Se connecter' })).toBeVisible();
  await expect(page.getByText('Scénario')).toHaveCount(0);
  await page.getByRole('button', { name: /Me connecter/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(shareTitle, { timeout: 3000 });
  await addShared(page, ['Scénario']);
  await expect(categories(page)).toContainText(['Scénario']);
});

test("An added category is the member's own, and no score travels with it", async ({ page, browser }) => {
  await onCategories(page);
  await createCategory(page, 'Scénario');
  await createCategory(page, 'Image');
  await openNewViewing(page, lighthouse);
  await score(page, 'Scénario', 4);
  await save(page);
  await openCategories(page);
  const link = await shareCategories(page, ['Scénario', 'Image']);

  const friend = await friendOf(browser);
  await openLink(friend, link);
  await addShared(friend, ['Scénario', 'Image']);
  await openNewViewing(friend, lighthouse);
  await expectScore(friend, 'Scénario', 0);
  await expectScore(friend, 'Image', 0);

  // The author renames one and deletes the other: the copies stay.
  await reopenCategories(page);
  await fillCategory(await openCategory(page, 'Scénario'), 'Récit');
  await editForm(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(item(categories(page), 'Récit')).toBeVisible();
  await deleteCategory(page, 'Image');
  await expect(categories(page)).toHaveCount(1);
  await reopenCategories(friend);
  await expect(categories(friend)).toHaveCount(2);
  await expect(item(categories(friend), 'Scénario')).toBeVisible();
  await expect(item(categories(friend), 'Image')).toBeVisible();

  // And the other way round.
  await deleteCategory(friend, 'Scénario');
  await expect(categories(friend)).toHaveCount(1);
  await fillCategory(await openCategory(friend, 'Image'), 'Lumière');
  await editForm(friend).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(item(categories(friend), 'Lumière')).toBeVisible();
  await reopenCategories(page);
  await expect(categories(page)).toHaveCount(1);
  await expect(item(categories(page), 'Récit')).toBeVisible();
  await openNewViewing(friend, lighthouse);
  await expect(category(friend, 'Lumière')).toBeVisible();
  await friend.context().close();
});

test('A shared category whose name the member already uses is shown as there and not added', async ({ page }) => {
  await onCategories(page);
  await createCategory(page, 'SCÉNARIO', ['Horreur']);
  await createCategory(page, 'Image');
  await deleteCategory(page, 'Image');
  await expect(categories(page)).toHaveCount(1);
  const link = linkTo([
    ['Scénario', null],
    ['Image', null],
    ['Montage', null],
    ['Décors', null],
  ] satisfies Shared[]);

  await openLink(page, link);
  await expect(item(shared(page), 'Scénario')).toContainText(alreadyThere);
  await expect(item(shared(page), 'Scénario').getByRole('checkbox', { disabled: false })).toHaveCount(0);
  // A deleted category frees its name.
  await expect(item(shared(page), 'Image')).not.toContainText(alreadyThere);
  await checkAccessibility(page);

  // A name taken after the screen was read, in another tab: it is left as typed, and the others are added.
  const tab = await page.context().newPage();
  await openCategories(tab);
  await createCategory(tab, 'montage', ['Drame']);
  await addShared(page, ['Image', 'Montage', 'Décors']);
  await page.reload();
  await expect(categories(page)).toHaveCount(4);
  await expect(item(categories(page), 'SCÉNARIO')).toContainText('Horreur');
  await expect(item(categories(page), 'montage')).toContainText('Drame');
  await expect(item(categories(page), 'Image')).toBeVisible();
  await expect(item(categories(page), 'Décors')).toBeVisible();
});

test('A broken or altered share link gives a message and adds nothing', async ({ page }) => {
  await onCategories(page);
  const good = linkTo([['Scénario', [27]]] satisfies Shared[]);
  const wrong = {
    'cut short': good.slice(0, -5),
    'nothing after #': '/shared-categories#',
    'not the data of a link': '/shared-categories#abc!%',
    'not a list': linkTo({ name: 'Scénario' }),
    'an empty list': linkTo([]),
    'a name too long': linkTo([
      ['Image', null],
      ['a'.repeat(41), null],
    ]),
    'a name with nothing to see': linkTo([['   ', null]]),
    'an unknown genre': linkTo([['Image', [999999]]]),
    'no genre chosen': linkTo([['Image', []]]),
    'something more': linkTo([['Image', null, 'member']]),
    'one name twice': linkTo([
      ['Image', null],
      ['image', null],
    ]),
  };
  for (const [what, link] of Object.entries(wrong)) {
    await openLink(page, link);
    await expect(page.getByRole('alert'), what).toContainText(/lien/i);
    await expect(confirmButton(page), what).toHaveCount(0);
  }
  await checkAccessibility(page);
  await reopenCategories(page);
  await none(page);
});

test('The server holds an imported category to the rules of a typed one', async ({ page, browser }) => {
  await onCategories(page);
  await createCategory(page, 'Sent name', ['Horreur']);
  await createCategory(page, 'Image');
  const link = await shareCategories(page, ['Sent name', 'Image']);

  const friend = await friendOf(browser);
  // The screen refuses such a link: the request is altered on its way instead.
  let alter = (_value: unknown): unknown => undefined;
  await friend.route('**/api/**', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.continue();
    const body = JSON.stringify(request.postDataJSON(), (_key, value) => alter(value) ?? value);
    await route.continue({ postData: body });
  });
  const name = (wrong: string) => (value: unknown) => (value === 'Sent name' ? wrong : undefined);
  const genres = (wrong: number[]) => (value: unknown) =>
    Array.isArray(value) && value.length === 1 && value[0] === 27 ? wrong : undefined;
  for (const change of [name(''), name('   '), name('a'.repeat(41)), genres([999999]), genres([])]) {
    alter = change;
    await openLink(friend, link);
    await expect(shared(friend)).toHaveCount(2);
    for (const box of await shared(friend).getByRole('checkbox').all()) await box.check();
    const answer = friend.waitForResponse((response) => response.request().method() !== 'GET');
    await confirmButton(friend).click();
    expect((await answer).status()).toBe(400);
    await expect(friend.getByRole('alert')).toBeVisible();
  }
  // Not even the one that was right.
  await reopenCategories(friend);
  await none(friend);
  await friend.context().close();
});

test('The application proposes seven categories on the categories page', async ({ page }) => {
  await onCategories(page);
  await expectProposals(page);
  await expect(proposed(page)).toHaveCount(7);
  for (const name of ['Scénario', 'Réalisation', 'Interprétation', 'Image', 'Musique']) {
    await expect(item(proposed(page), name)).toContainText('Tous les genres');
  }
  await expect(item(proposed(page), 'Frissons')).toContainText('Horreur');
  await expect(item(proposed(page), 'Rires')).toContainText('Comédie');
  await checkAccessibility(page);
});

test('A proposed category is added as a copy of its own, unless the member has its name', async ({ page }) => {
  await onCategories(page);
  await expectProposals(page);
  await createCategory(page, 'scénario', ['Drame']);
  await expect(item(proposed(page), 'Scénario')).toContainText(alreadyThere);
  await expect(item(proposed(page), 'Scénario').getByRole('button')).toHaveCount(0);

  await item(proposed(page), 'Frissons')
    .getByRole('button', { name: /^Ajouter/ })
    .click();
  await expect(item(categories(page), 'Frissons')).toContainText('Horreur');
  await expect(item(proposed(page), 'Frissons')).toContainText(alreadyThere);
  await checkAccessibility(page);
  await page.reload();
  await expect(categories(page)).toHaveCount(2);
  await expect(item(proposed(page), 'Frissons').getByRole('button')).toHaveCount(0);

  // The copy is changed like any other, and the proposal keeps its name and genres.
  await fillCategory(await openCategory(page, 'Frissons'), 'Peur', ['Thriller']);
  await editForm(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(item(categories(page), 'Peur')).toBeVisible();
  await expect(item(proposed(page), 'Frissons')).toContainText('Horreur');
  await item(proposed(page), 'Frissons')
    .getByRole('button', { name: /^Ajouter/ })
    .click();
  await expect(categories(page)).toHaveCount(3);
  await deleteCategory(page, 'Frissons');
  await expect(item(proposed(page), 'Frissons').getByRole('button', { name: /^Ajouter/ })).toBeVisible();
});

test('The screen of a share link and the proposals say when they are loading or fail', async ({ page }) => {
  await join(page);
  const link = linkTo([['Montage', null]] satisfies Shared[]);
  const release = await holdData(page);
  await openLink(page, link);
  await expect(page.getByRole('status').filter({ hasText: /chargement/i })).toBeVisible();
  release();
  await expect(shared(page)).toHaveCount(1);

  await cutData(page);
  await shared(page).getByRole('checkbox', { name: 'Montage' }).check();
  await confirmButton(page).click();
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);
  await expect(shared(page).getByRole('checkbox', { name: 'Montage' })).toBeChecked();
  await checkAccessibility(page);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(shareTitle);
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);
  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(shared(page)).toHaveCount(1);

  await reopenCategories(page);
  await none(page);
  await expectProposals(page);
  await cutData(page);
  await item(proposed(page), 'Image')
    .getByRole('button', { name: /^Ajouter/ })
    .click();
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);
  await checkAccessibility(page);
  await page.unroute('**/api/**');
  await reopenCategories(page);
  await none(page);
});
