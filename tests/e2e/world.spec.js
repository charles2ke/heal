import { TODAY, expect, savedData, seed, test } from './fixtures.js';

const TREES = 'Join a local tree-planting or rewilding day.';

test('lists all 17 goals and 51 actions', async ({ page }) => {
  await page.goto('/world.html');
  await expect(page.locator('#goal-list > li')).toHaveCount(17);
  await expect(page.locator('#goal-list .action')).toHaveCount(51);
  await expect(page.locator('#results-count')).toHaveText('Showing 51 actions across 17 goals.');
  await expect(page.getByRole('heading', { name: 'Goal 13: Climate Action' })).toBeVisible();
  await expect(page.locator('#pledges-empty')).toBeVisible();
});

test('links each goal to the UN safely', async ({ page }) => {
  await page.goto('/world.html');
  const link = page.getByRole('link', { name: 'Learn more about Goal 6 from the UN (opens in a new tab)' });
  await expect(link).toHaveAttribute('href', 'https://sdgs.un.org/goals/goal6');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

test('searches and filters, and keeps the filters in the address', async ({ page }) => {
  await page.goto('/world.html');
  const search = page.getByLabel('Search actions');

  await search.fill('tree');
  await expect(page.locator('#goal-list > li')).toHaveCount(1);
  await expect(page.locator('#results-count')).toHaveText('Showing 1 action across 1 goal.');
  await expect(page).toHaveURL(/\/world\.html\?q=tree$/);

  await search.fill('');
  await page.getByLabel('Type of action').selectOption('give');
  await expect(page).toHaveURL(/\?type=give$/);
  const tags = page.locator('#goal-list .tag');
  await expect(tags.first()).toBeVisible();
  for (const tag of await tags.allTextContents()) expect(tag).toBe('Donate');

  await search.fill('zzzz');
  await expect(page.locator('#results-count')).toHaveText('No actions match. Try another word or type of action.');
  await expect(page.locator('#goal-list > li')).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(page.locator('#goal-list > li')).toHaveCount(17);
  await expect(page).toHaveURL(/\/world\.html$/);
});

test('opens with filters from a shared link', async ({ page }) => {
  await page.goto('/world.html?q=water&type=habit');
  await expect(page.getByLabel('Search actions')).toHaveValue('water');
  await expect(page.getByLabel('Type of action')).toHaveValue('habit');
  await expect(page.locator('#goal-list > li .goal-head h3')).toHaveText(['Goal 6: Clean Water and Sanitation', 'Goal 14: Life Below Water']);
});

test('ignores a nonsense type in the address', async ({ page }) => {
  await page.goto('/world.html?type=<script>');
  await expect(page.getByLabel('Type of action')).toHaveValue('all');
  await expect(page.locator('#goal-list > li')).toHaveCount(17);
});

test('pledges, completes and removes an action', async ({ page }) => {
  await page.goto('/world.html');
  const pledge = page.getByRole('button', { name: `Pledge “${TREES}”` });
  await expect(pledge).toHaveAttribute('aria-pressed', 'false');

  await pledge.click();
  await expect(pledge).toHaveAttribute('aria-pressed', 'true');
  await expect(pledge).toBeFocused();
  await expect(page.locator('#pledge-list > li')).toHaveCount(1);
  await expect(page.locator('#pledges-summary')).toHaveText("1 in progress, 0 done. Tick a pledge when you've done it.");

  const checkbox = page.getByRole('checkbox', { name: TREES });
  await checkbox.check();
  await expect(checkbox).toBeChecked();
  await expect(checkbox).toBeFocused();
  await expect(page.locator('#pledge-list > li')).toContainText('done Tue 10 Mar');
  expect((await savedData(page)).pledges[0]).toMatchObject({ goal: 13, actionId: 'g13-plant-trees', createdAt: TODAY, doneAt: TODAY });

  await page.reload();
  await expect(page.getByRole('checkbox', { name: TREES })).toBeChecked();
  await expect(page.getByRole('button', { name: `Pledge “${TREES}”` })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('checkbox', { name: TREES }).uncheck();
  // Wait for the save to finish before reading what was saved.
  await expect(page.locator('#pledge-list > li')).not.toContainText('done Tue 10 Mar');
  expect((await savedData(page)).pledges[0].doneAt).toBeNull();

  await page.getByRole('button', { name: `Remove “${TREES}”` }).click();
  await expect(page.locator('#pledge-list > li')).toHaveCount(0);
  await expect(page.locator('#pledges-heading')).toBeFocused();
  await expect(page.getByRole('button', { name: `Pledge “${TREES}”` })).toHaveAttribute('aria-pressed', 'false');
});

test('pressing a pledge again takes it back', async ({ page }) => {
  await page.goto('/world.html');
  const pledge = page.getByRole('button', { name: `Pledge “${TREES}”` });
  await pledge.click();
  await pledge.click();
  await expect(pledge).toHaveAttribute('aria-pressed', 'false');
  expect((await savedData(page)).pledges).toEqual([]);
});

test('makes, completes and keeps a pledge in your own words', async ({ page }) => {
  const LITTER = 'Pick up litter on the beach every week';
  await page.goto('/world.html');
  const goal = page.getByRole('combobox', { name: 'Global Goal' });
  const text = page.getByLabel('What will you do?');
  const add = page.getByRole('button', { name: 'Add pledge' });
  const status = page.locator('#own-pledge-status');
  const pledges = page.locator('#pledge-list > li');
  await expect(goal.locator('option')).toHaveCount(18);

  await add.click();
  await expect(status).toHaveText('Choose the Global Goal your pledge helps with.');
  await expect(goal).toBeFocused();
  await goal.selectOption({ label: 'Goal 14: Life Below Water' });
  await add.click();
  await expect(status).toHaveText("Write what you'll do first.");
  await expect(text).toBeFocused();

  await text.fill(`  ${LITTER.replace('beach', 'beach  ')} `);
  await text.press('Enter');
  await expect(status).toHaveText("Pledged. Tick it off when you've done it.");
  await expect(text).toHaveValue('');
  await expect(pledges).toHaveCount(1);
  await expect(pledges.locator('.pledge-meta')).toHaveText('Goal 14: Life Below Water · your own idea');
  await expect(page.locator('#pledges-empty')).toBeHidden();
  const [saved] = (await savedData(page)).pledges;
  expect(saved).toMatchObject({ goal: 14, text: LITTER, createdAt: TODAY, doneAt: null });
  expect(saved.actionId).toMatch(/^own-/);

  await text.fill(LITTER.toUpperCase());
  await add.click();
  await expect(status).toHaveText("You've already pledged that for this goal.");
  await expect(pledges).toHaveCount(1);

  await page.getByRole('checkbox', { name: LITTER }).check();
  await expect(pledges.locator('.pledge-meta')).toHaveText('Goal 14: Life Below Water · your own idea · done Tue 10 Mar');
  await page.reload();
  await expect(page.getByRole('checkbox', { name: LITTER })).toBeChecked();
  await expect(page.locator('#pledges-summary')).toHaveText("0 in progress, 1 done. Tick a pledge when you've done it.");
});

test('says when you have too many pledges to make your own', async ({ page }) => {
  const pledges = Array.from({ length: 200 }, (_, index) => ({
    id: `p${index}`,
    goal: 1,
    actionId: `own-${index}`,
    text: `Pledge ${index}`,
    createdAt: TODAY,
    doneAt: null,
  }));
  await seed(page, { pledges });
  await page.goto('/world.html');
  await page.getByRole('combobox', { name: 'Global Goal' }).selectOption('14');
  await page.getByLabel('What will you do?').fill('Pick up litter');
  await page.getByRole('button', { name: 'Add pledge' }).click();
  await expect(page.locator('#own-pledge-status')).toHaveText('You have reached the limit of 200 pledges. Remove one before adding another.');
  expect((await savedData(page)).pledges).toHaveLength(200);
});
