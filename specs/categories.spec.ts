import { deleteAccount, download, openMyData, otherPerson, values } from './account';
import {
  average,
  categories,
  category,
  createCategory,
  deleteCategory,
  editForm,
  expectAverage,
  expectScore,
  fillCategory,
  handNote,
  newForm,
  openCategories,
  openCategory,
  save,
  score,
  stars,
} from './categories';
import { interceptWrite, replay } from './devices';
import {
  entries,
  fillViewing,
  lighthouse,
  logViewing,
  midnight,
  openNewViewing,
  openViewing,
  saveChange,
} from './films';
import { join } from './members';
import { privateServer } from './private-server';
import { checkAccessibility, cutData, expect, holdData, test } from './support';

// The invented films are all dramas (« Drame »): a category for horror films does not apply to them.

test('A member creates categories of their own, for all genres or only some', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await expect(page.getByText(/aucune catégorie/i)).toBeVisible();
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await createCategory(page, 'Scénario');
  await createCategory(page, 'Frissons', ['Horreur']);
  await createCategory(page, 'Acteurs', ['Drame', 'Comédie']);
  expect(await page.evaluate(() => 'sameDocument' in window), 'no full page load').toBe(true);

  await page.reload();
  await expect(categories(page)).toHaveCount(3);
  await expect(categories(page).filter({ hasText: 'Scénario' })).toContainText('Tous les genres');
  await expect(categories(page).filter({ hasText: 'Frissons' })).toContainText('Horreur');
  for (const genre of ['Drame', 'Comédie']) {
    await expect(categories(page).filter({ hasText: 'Acteurs' })).toContainText(genre);
  }
  await checkAccessibility(page);
});

test('A category needs a name of 40 characters at most that no other one of the member has', async ({
  page,
  browser,
}) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Émotion');
  await fillCategory(newForm(page), 'émotion');
  await page.getByRole('button', { name: 'Créer la catégorie' }).click();
  await expect(page.getByRole('alert')).toContainText(/existe déjà/i);
  await page.reload();
  await expect(categories(page)).toHaveCount(1);
  await createCategory(page, 'Image');
  await fillCategory(await openCategory(page, 'Image'), 'émotion');
  await editForm(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('alert')).toContainText(/existe déjà/i);
  await page.reload();
  await expect(categories(page)).toHaveCount(2);
  await expect(categories(page).filter({ hasText: 'Image' })).toHaveCount(1);

  const field = newForm(page).getByLabel('Nom de la catégorie');
  await field.fill('a'.repeat(41));
  await expect(field).toHaveValue('a'.repeat(40));
  // The server holds both limits too, for a new name and a changed one: the request is altered on its way.
  let wrong = '';
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.continue();
    const body = JSON.stringify(request.postDataJSON(), (_key, value) => (value === 'Sent name' ? wrong : value));
    await route.continue({ postData: body });
  });
  const refused = async (form: ReturnType<typeof newForm>, button: string) => {
    for (const name of ['', '   ', 'a'.repeat(41)]) {
      wrong = name;
      await form.getByLabel('Nom de la catégorie').fill('Sent name');
      const answer = page.waitForResponse((response) => response.request().method() !== 'GET');
      await form.getByRole('button', { name: button }).click();
      expect((await answer).status(), `name « ${name} »`).toBe(400);
    }
  };
  await refused(newForm(page), 'Créer la catégorie');
  await openCategory(page, 'Image');
  await refused(editForm(page), 'Enregistrer');
  await page.reload();
  await expect(categories(page)).toHaveCount(2);
  await expect(categories(page).filter({ hasText: 'Image' })).toHaveCount(1);

  // Another member has names of their own.
  const other = await otherPerson(browser);
  await join(other);
  await openCategories(other);
  await createCategory(other, 'Scénario');
  await other.context().close();
});

test('A member renames a category and changes its genres', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Image', ['Drame']);
  await fillCategory(await openCategory(page, 'Image'), 'Photographie', ['Horreur']);
  await editForm(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(categories(page)).toContainText(['Photographie']);

  await page.reload();
  await expect(categories(page)).toHaveCount(1);
  await expect(categories(page)).toContainText(['Horreur']);
  await expect(categories(page)).not.toContainText(['Image']);
  await expect(categories(page)).not.toContainText(['Drame']);
});

test('A category is deleted only after a confirmation, and its name can be used again', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Musique');
  page.once('dialog', (dialog) => dialog.dismiss().catch(() => {}));
  await categories(page)
    .getByRole('button', { name: /^Supprimer/ })
    .click();
  await page.reload();
  await expect(categories(page)).toHaveCount(1);

  await deleteCategory(page, 'Musique');
  await expect(categories(page)).toHaveCount(0);
  await createCategory(page, 'Musique');
});

test('The categories screen says when it is loading, and when it cannot load or save', async ({ page }) => {
  await join(page);
  const release = await holdData(page);
  await openCategories(page);
  await expect(page.getByRole('status').filter({ hasText: /chargement/i })).toBeVisible();
  release();
  await expect(page.getByText(/aucune catégorie/i)).toBeVisible();
  await cutData(page);
  await fillCategory(newForm(page), 'Montage');
  await page.getByRole('button', { name: 'Créer la catégorie' }).click();
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);
  await expect(newForm(page).getByLabel('Nom de la catégorie')).toHaveValue('Montage');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes catégories');
  await expect(page.getByRole('alert')).toContainText(/réessayez/i);
});

test('A film is rated on the categories of its genres, and its note is their average', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await createCategory(page, 'Émotion', ['Drame', 'Comédie']);
  await createCategory(page, 'Frissons', ['Horreur']);

  await openNewViewing(page, lighthouse);
  await expectScore(page, 'Scénario', 0);
  await expectScore(page, 'Émotion', 0);
  await expect(category(page, 'Frissons')).toHaveCount(0);
  await expect(handNote(page)).toBeVisible();
  // 3.25: a tie goes upwards.
  await score(page, 'Scénario', 4);
  await score(page, 'Émotion', 2.5);
  await expectAverage(page, '3,5');
  await expect(handNote(page)).toHaveCount(0);
  await save(page);
  await expect(entries(page)).toContainText(['3,5 / 5']);

  await openViewing(page, lighthouse);
  await expectScore(page, 'Scénario', 4);
  await expectScore(page, 'Émotion', 2.5);
  await expectAverage(page, '3,5');
});

test('A film with no genre only gets the categories for all genres', async ({ page }) => {
  const server = await privateServer();
  await server.serve(page.context());
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await createCategory(page, 'Frissons', ['Horreur']);
  // The viewing saves the film, whose genres are then taken away.
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '3' });
  await server.rows("UPDATE films SET genre_ids = '[]'");
  await openNewViewing(page, lighthouse);
  await expect(category(page, 'Scénario')).toBeVisible();
  await expect(category(page, 'Frissons')).toHaveCount(0);
});

test('An empty category is ignored and the average is rounded to the nearest half star', async ({ page }) => {
  await join(page);
  await openCategories(page);
  for (const name of ['Scénario', 'Image', 'Son']) await createCategory(page, name);
  await openNewViewing(page, lighthouse);
  await score(page, 'Scénario', 5);
  await score(page, 'Image', 4);
  await expectAverage(page, '4,5');
  // 3.17 goes down, 4.33 up.
  await score(page, 'Scénario', 3);
  await score(page, 'Image', 3);
  await score(page, 'Son', 3.5);
  await expectAverage(page, '3');
  await score(page, 'Scénario', 5);
  await score(page, 'Image', 4);
  await score(page, 'Son', 4);
  await expectAverage(page, '4,5');
  await save(page);
  await expect(entries(page)).toContainText(['4,5 / 5']);
});

test('A note set by hand stays until a category score is saved', async ({ page }) => {
  await join(page);
  await logViewing(page, lighthouse, { date: '2026-03-12', rating: '4.5' });
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await page.goto('/diary');
  await expect(entries(page)).toContainText(['4,5 / 5']);

  await openViewing(page, lighthouse);
  await page.getByLabel('Critique').fill('Revu depuis.');
  await saveChange(page);
  await expect(entries(page)).toContainText(['4,5 / 5']);

  await openViewing(page, lighthouse);
  await score(page, 'Scénario', 2);
  await expectAverage(page, '2');
  await score(page, 'Scénario', 0);
  await expect(handNote(page)).toHaveAttribute('aria-valuetext', '4,5 sur 5');
  await score(page, 'Scénario', 2);
  await saveChange(page);
  await expect(entries(page)).toContainText(['2 / 5']);
});

test('Clearing every score of a saved viewing leaves it without a note', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await openNewViewing(page, lighthouse);
  await score(page, 'Scénario', 4);
  await save(page);

  await openViewing(page, lighthouse);
  await score(page, 'Scénario', 0);
  await expect(average(page)).toHaveCount(0);
  await expect(handNote(page)).toHaveAttribute('aria-valuetext', 'Sans note');
  await saveChange(page);
  await expect(entries(page)).toContainText(['Sans note']);
});

test('A new category changes no viewing until it is scored there', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await openNewViewing(page, lighthouse);
  await score(page, 'Scénario', 4);
  await save(page);
  await openCategories(page);
  await createCategory(page, 'Image');

  await page.goto('/diary');
  await openViewing(page, lighthouse);
  await expectScore(page, 'Image', 0);
  await expectAverage(page, '4');
  await saveChange(page);
  await expect(entries(page)).toContainText(['4 / 5']);
  await openViewing(page, lighthouse);
  await score(page, 'Image', 2);
  await saveChange(page);
  await expect(entries(page)).toContainText(['3 / 5']);
});

test('A deleted category keeps its scores on the viewings already rated with it', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await createCategory(page, 'Image');
  await openNewViewing(page, lighthouse);
  await score(page, 'Scénario', 5);
  await score(page, 'Image', 2);
  await save(page);
  await openCategories(page);
  await deleteCategory(page, 'Image');
  await expect(categories(page)).toHaveCount(1);

  await page.goto('/diary');
  await expect(entries(page)).toContainText(['3,5 / 5']);
  await openViewing(page, lighthouse);
  await expectScore(page, 'Image', 2);
  await expect(category(page, 'Image')).toContainText(/supprimée/i);
  await saveChange(page);
  await expect(entries(page)).toContainText(['3,5 / 5']);

  await openNewViewing(page, midnight);
  await expect(category(page, 'Scénario')).toBeVisible();
  await expect(category(page, 'Image')).toHaveCount(0);
});

test('Renaming a category or changing its genres keeps the scores already given', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Image', ['Drame']);
  await openNewViewing(page, lighthouse);
  await score(page, 'Image', 4);
  await save(page);
  await openCategories(page);
  await fillCategory(await openCategory(page, 'Image'), 'Photographie', ['Horreur']);
  await editForm(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(categories(page)).toContainText(['Photographie']);

  await page.goto('/diary');
  await expect(entries(page)).toContainText(['4 / 5']);
  await openViewing(page, lighthouse);
  await expectScore(page, 'Photographie', 4);
  await score(page, 'Photographie', 3);
  await saveChange(page);
  await expect(entries(page)).toContainText(['3 / 5']);
  await openNewViewing(page, midnight);
  await expect(handNote(page)).toBeVisible();
  await expect(category(page, 'Photographie')).toHaveCount(0);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('A category score is set by touch or keyboard, and announced to a screen reader', async ({ page }) => {
    await join(page);
    await openCategories(page);
    await createCategory(page, 'Scénario');
    await openNewViewing(page, lighthouse);
    const box = (await stars(page, 'Scénario').boundingBox()) ?? { width: 0, height: 0 };
    expect(box.height).toBeGreaterThanOrEqual(44);
    await stars(page, 'Scénario').tap({ position: { x: box.width * 0.66, y: box.height / 2 } });
    await expectScore(page, 'Scénario', 3.5);
    await stars(page, 'Scénario').press('ArrowLeft');
    await expectScore(page, 'Scénario', 3);
    await category(page, 'Scénario')
      .getByRole('button', { name: /Monter/ })
      .press('Enter');
    await expectScore(page, 'Scénario', 3.5);
    await category(page, 'Scénario')
      .getByRole('button', { name: /Baisser/ })
      .tap();
    await expect(category(page, 'Scénario').getByRole('status')).toHaveText(/^3( sur | \/ )5$/);
    await checkAccessibility(page);
  });
});

test('The server refuses a category score that is not a half star from 0.5 to 5', async ({ page }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Scénario');
  await createCategory(page, 'Image');
  await openNewViewing(page, lighthouse);
  await fillViewing(page, { date: '2026-03-12', rating: '0' });
  // The average, 3.5, differs from the score that is changed below.
  await score(page, 'Scénario', 4.5);
  await score(page, 'Image', 2);

  // The stars cannot enter a wrong score: the request is changed on its way. Scores travel in stars, as the note does.
  let wrong = 0;
  let changed = 0;
  await page.route('**/api/entries**', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const body = JSON.stringify(request.postDataJSON(), (_key, value) => {
      if (value !== 4.5 && value !== '4.5') return value;
      changed += 1;
      return typeof value === 'number' ? wrong : String(wrong);
    });
    await route.continue({ postData: body });
  });
  for (const value of [5.5, 3.7, -1]) {
    wrong = value;
    const answer = page.waitForResponse((response) => response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    expect((await answer).status(), `score ${value}`).toBe(400);
    await expect(page.getByRole('alert')).toContainText('Choisissez une note');
  }
  expect(changed).toBe(3);
  await page.goto('/diary');
  await expect(page.getByText("Aucun film pour l'instant")).toBeVisible();

  // A saved viewing is changed under the same limits.
  await openNewViewing(page, lighthouse);
  await score(page, 'Scénario', 4);
  await score(page, 'Image', 2);
  await save(page);
  await openViewing(page, lighthouse);
  await score(page, 'Scénario', 4.5);
  for (const value of [5.5, 3.7]) {
    wrong = value;
    const answer = page.waitForResponse((response) => response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    expect((await answer).status(), `changed score ${value}`).toBe(400);
  }
  await page.goto('/diary');
  await expect(entries(page)).toContainText(['3 / 5']);
});

test('Other members see the category scores of a viewing, and cannot change them', async ({ page, browser }) => {
  const name = await join(page);
  await openCategories(page);
  await createCategory(page, 'Writing');
  await createCategory(page, 'Picture');
  await openNewViewing(page, lighthouse);
  await score(page, 'Writing', 4);
  await score(page, 'Picture', 2.5);
  await save(page);

  const other = await otherPerson(browser);
  await join(other);
  await other.goto('/members');
  await other.getByRole('link', { name }).click();
  const entry = entries(other).filter({ hasText: lighthouse });
  await expect(entry).toContainText('3,5 / 5');
  await expect(entry).toContainText(/Writing\s*:?\s*4 (\/|sur) 5/);
  await expect(entry).toContainText(/Picture\s*:?\s*2,5 (\/|sur) 5/);
  await expect(entry.getByRole('slider')).toHaveCount(0);
  await expect(entry.getByRole('button')).toHaveCount(0);
  await checkAccessibility(other);
  // Seeing them does not make them theirs.
  await openCategories(other);
  await expect(categories(other)).toHaveCount(0);
  await other.context().close();
});

test("A member cannot change, delete or rate with another member's category", async ({ page, browser }) => {
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Mine');

  // The requests by which the author would change, rate with, then delete the category.
  await fillCategory(await openCategory(page, 'Mine'), 'Changed');
  const change = await interceptWrite(page, () => editForm(page).getByRole('button', { name: 'Enregistrer' }).click());
  await openNewViewing(page, lighthouse);
  await score(page, 'Mine', 4);
  const rating = await interceptWrite(page, () => page.getByRole('button', { name: 'Enregistrer' }).click());
  await openCategories(page);
  const deletion = await interceptWrite(page, () => deleteCategory(page, 'Mine'));

  const intruder = await otherPerson(browser);
  await join(intruder);
  for (const write of [change, deletion]) expect([403, 404]).toContain(await replay(intruder, write));
  expect([400, 403, 404]).toContain(await replay(intruder, rating));
  await intruder.goto('/diary');
  await expect(intruder.getByText("Aucun film pour l'instant")).toBeVisible();

  // Nor by changing a viewing of their own: the request that does it is given the body with the other's category.
  await logViewing(intruder, lighthouse, { date: '2026-03-12', rating: '2' });
  await openViewing(intruder, lighthouse);
  const own = await interceptWrite(intruder, () => intruder.getByRole('button', { name: 'Enregistrer' }).click());
  expect([400, 403, 404]).toContain(await replay(intruder, { ...own, body: rating.body }));
  await intruder.goto('/diary');
  await expect(entries(intruder)).toContainText(['2 / 5']);
  await expect(intruder.getByText('Mine')).toHaveCount(0);
  await page.reload();
  await expect(categories(page)).toContainText(['Mine']);

  // Sent by their author, the same requests work: the refusal was about who asked.
  for (const write of [change, rating, deletion]) expect(await replay(page, write)).toBeLessThan(300);
  await intruder.context().close();
});

test("Categories and scores are in their member's export only, and go with the account", async ({ page, browser }) => {
  const server = await privateServer();
  await server.serve(page.context());
  const other = await otherPerson(browser, server);
  await join(other);
  await openCategories(other);
  await createCategory(other, 'Stranger category');
  await join(page);
  await openCategories(page);
  await createCategory(page, 'Exported category', ['Drame']);
  await createCategory(page, 'Second category');
  await openNewViewing(page, lighthouse);
  await score(page, 'Exported category', 4);
  await score(page, 'Second category', 1.5);
  await save(page);

  await openMyData(page);
  const file = await download(page);
  for (const mine of ['Exported category', 'Second category', 4, 1.5]) expect(values(file.data)).toContain(mine);
  expect(file.text).not.toContain('Stranger category');
  await deleteAccount(page);
  await openCategories(other);
  await expect(categories(other)).toContainText(['Stranger category']);
  await openMyData(other);
  await deleteAccount(other);
  await other.context().close();
  const tables = await server.rows(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '_*' AND name NOT LIKE 'sqlite%'",
  );
  // Films come from TMDB and belong to nobody: every other table is empty again.
  for (const { name } of tables.filter((table) => table.name !== 'films')) {
    expect(await server.rows(`SELECT * FROM "${name}"`), `rows left in ${name}`).toEqual([]);
  }
});
