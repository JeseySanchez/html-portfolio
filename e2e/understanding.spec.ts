import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The learner model's view of a path (/design/understanding), on fixed evidence.

test.describe('what you know', () => {
  test('summarises the path and explains each concept', async ({ page }) => {
    await page.goto('/design/understanding');
    await expect(page.getByText('Of 6 concepts: 1 mastered, 1 proficient, 2 being practised. 1 needs review.')).toBeVisible();
    const row = (name: string) => page.getByRole('heading', { level: 3, name, exact: true }).locator('xpath=ancestor::li[1]');
    await expect(row('Mean')).toContainText('Mastered');
    await expect(row('Median')).toContainText('Proficient: 5 of your last 5 answers were right. To count as mastered it still needs');
    await expect(row('Outliers')).toContainText('Needs review');
    await expect(row('Standard deviation')).toContainText('Introduced');
    await expect(row('Normal distribution').getByRole('link')).toHaveText('Open “The bell curve”');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`has no axe violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/design/understanding');
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
