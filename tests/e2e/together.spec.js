import { KINDNESS_IDEAS } from '../../assets/js/data/kindness-ideas.js';
import { ideaIndexForDay } from '../../assets/js/kindness.js';
import { TODAY, expect, savedData, seed, test } from './fixtures.js';

const todaysIdea = KINDNESS_IDEAS[ideaIndexForDay(TODAY)];
const nextIdea = KINDNESS_IDEAS[(ideaIndexForDay(TODAY) + 1) % KINDNESS_IDEAS.length];

function stat(page, label) {
  return page.locator('#kindness-stats .stat', { has: page.locator('dt', { hasText: label }) }).locator('dd');
}

test("shows today's idea and logs it once", async ({ page }) => {
  await page.goto('/together.html');
  await expect(page.locator('#idea-text')).toHaveText(todaysIdea.text);

  const done = page.locator('#idea-done');
  await expect(done).toHaveText('I did it');
  await done.click();
  await expect(page.locator('#idea-status')).toHaveText('Logged. Thank you for making the world a little kinder.');
  await expect(done).toHaveText('✓ Done today');
  await expect(done).toHaveAttribute('aria-disabled', 'true');
  await expect(done).toBeFocused();
  await expect(stat(page, 'Today')).toHaveText('1');
  await expect(stat(page, 'Day streak')).toHaveText('1');
  await expect(page.locator('#recent-acts > li').first()).toContainText(todaysIdea.text);

  // aria-disabled keeps the button focusable, so a keyboard user can still press it.
  await done.press('Enter');
  await expect(page.locator('#idea-status')).toHaveText("You've already logged this one today. Thank you!");
  expect((await savedData(page)).kindness).toHaveLength(1);
});

test('shows another idea on request', async ({ page }) => {
  await page.goto('/together.html');
  await page.getByRole('button', { name: 'Show another idea' }).click();
  await expect(page.locator('#idea-text')).toHaveText(nextIdea.text);
  await page.getByRole('button', { name: 'I did it' }).click();
  await expect(page.locator('#idea-status')).toHaveText('Logged. Thank you for making the world a little kinder.');
  expect((await savedData(page)).kindness[0]).toMatchObject({ date: TODAY, ideaId: nextIdea.id, text: nextIdea.text });
});

test.describe('sharing an idea', () => {
  const shareText = (idea) => `Here's a small act of kindness for today: ${idea.text} Want to try it too?`;

  test("passes the idea shown to the device's share menu", async ({ page }) => {
    await page.addInitScript(() => {
      window.shared = [];
      navigator.share = async (data) => {
        window.shared.push(data);
        if (window.closeShareMenu) throw new DOMException('Share cancelled', 'AbortError');
      };
      window.copied = [];
      navigator.clipboard.writeText = async (text) => {
        window.copied.push(text);
      };
    });
    await page.goto('/together.html');
    const status = page.locator('#idea-status');
    const share = page.getByRole('button', { name: 'Share this idea' });

    await page.getByRole('button', { name: 'Show another idea' }).click();
    await share.click();
    await expect(status).toHaveText('Shared. Thank you for spreading kindness.');
    expect(await page.evaluate(() => window.shared)).toEqual([
      { title: 'A small act of kindness', text: shareText(nextIdea), url: page.url() },
    ]);

    // Closing the share menu without choosing anything says nothing and copies nothing.
    await page.getByRole('button', { name: 'Show another idea' }).click();
    await page.evaluate(() => {
      window.closeShareMenu = true;
    });
    await share.click();
    await expect.poll(() => page.evaluate(() => window.shared.length)).toBe(2);
    await expect(status).toHaveText('');
    expect(await page.evaluate(() => window.copied)).toEqual([]);
    expect(await savedData(page)).toBeNull();
  });

  test('copies the idea where there is no share menu', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      delete Navigator.prototype.share;
    });
    await page.goto('/together.html');
    const status = page.locator('#idea-status');
    const copy = page.getByRole('button', { name: 'Copy this idea' });

    await copy.click();
    await expect(status).toHaveText('Copied. Paste it into a message to a friend.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${shareText(todaysIdea)}\n${page.url()}`);

    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException('Blocked', 'NotAllowedError'));
    });
    await copy.click();
    await expect(status).toHaveText("This browser couldn't copy the idea. You can select the text above and copy it yourself.");
  });
});

test('logs and removes your own acts', async ({ page }) => {
  await page.goto('/together.html');
  const input = page.getByLabel('What did you do?');

  await page.getByRole('button', { name: 'Log it' }).click();
  await expect(page.locator('#act-status')).toHaveText('Write what you did first.');

  await input.fill('Shovelled snow for a neighbour');
  await input.press('Enter');
  await expect(page.locator('#act-status')).toHaveText('Logged. Every act counts.');
  await expect(input).toHaveValue('');
  await expect(page.locator('#recent-acts > li')).toHaveCount(1);
  await expect(page.locator('#recent-acts > li').first()).toContainText('Today');

  await page.getByRole('button', { name: 'Remove “Shovelled snow for a neighbour”' }).click();
  await expect(page.locator('#recent-acts > li')).toHaveCount(0);
  await expect(page.locator('#recent-empty')).toBeVisible();
  await expect(page.locator('#recent-heading')).toBeFocused();
});

test('counts a streak of kind days', async ({ page }) => {
  await seed(page, {
    kindness: [
      { id: 'd', date: '2026-02-27', ideaId: null, text: 'Older' },
      { id: 'e', date: '2026-02-28', ideaId: null, text: 'Older still' },
      { id: 'a', date: '2026-03-01', ideaId: null, text: 'Old one' },
      { id: 'b', date: '2026-03-08', ideaId: null, text: 'Sunday' },
      { id: 'c', date: '2026-03-09', ideaId: null, text: 'Monday' },
    ],
  });
  await page.goto('/together.html');
  await expect(stat(page, 'Day streak')).toHaveText('2');
  await expect(stat(page, 'Longest streak')).toHaveText('3');
  await expect(stat(page, 'Last 7 days')).toHaveText('2');
  await expect(stat(page, 'All time')).toHaveText('5');
  await expect(page.locator('#recent-acts > li').first()).toContainText('Monday');
});

test('stays in sync with other open tabs', async ({ page, context }) => {
  await page.goto('/together.html');
  const other = await context.newPage();
  await other.goto('/together.html');
  await other.getByLabel('What did you do?').fill('Sent a thank-you card');
  await other.getByRole('button', { name: 'Log it' }).click();
  await expect(page.locator('#recent-acts')).toContainText('Sent a thank-you card');
  await expect(stat(page, 'Today')).toHaveText('1');
  await other.close();
});
