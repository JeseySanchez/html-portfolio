import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Learning Home panels on fixed data (/design/home). Collecting study time and the signed-in page
// need a session and are covered by the database tests.

test.describe('learning home', () => {
  test('shows the week, the streak, due cards and the paths', async ({ page }) => {
    await page.goto('/design/home');
    const week = page.getByRole('region', { name: 'Your last 7 days' });
    await expect(week.getByRole('meter', { name: 'Minutes studied against your weekly target' })).toHaveAttribute('aria-valuetext', '155 of 180 minutes');
    await expect(week.getByRole('table', { name: 'Minutes studied per day' }).getByRole('row')).toHaveCount(8);
    await expect(week.getByText('5 of 7')).toBeVisible();
    await expect(week.getByText('4 days')).toBeVisible();

    const cards = page.getByRole('region', { name: 'Flashcards' });
    await expect(cards.getByText('14')).toBeVisible();
    await expect(cards.getByRole('link', { name: 'Review now' })).toHaveAttribute('href', '/flashcards/review');

    await expect(page.getByRole('region', { name: 'Pick up where you left off' }).getByRole('link', { name: 'Continue reading' })).toBeVisible();
    const paths = page.getByRole('region', { name: 'Your paths' });
    await expect(paths.getByRole('listitem')).toHaveCount(2);
    await expect(paths.getByText('Every lesson read.')).toBeVisible();
  });

  test('explains what appears once the learner starts', async ({ page }) => {
    await page.goto('/design/home?view=new');
    await expect(page.getByText('Nothing yet in the last 7 days.')).toBeVisible();
    await expect(page.getByText('No cards yet')).toBeVisible();
    await expect(page.getByText('Starts with your next session')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Pick up where you left off' })).toHaveCount(0);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`has no accessibility violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/design/home');
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
