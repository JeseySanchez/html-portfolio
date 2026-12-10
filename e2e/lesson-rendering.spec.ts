import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The lesson renderer on a fixed sample (/design/lesson): every element a generated lesson can contain.

test.describe('lesson rendering', () => {
  test('renders callouts, math, code and tables', async ({ page }) => {
    await page.goto('/design/lesson');
    const article = page.locator('article.lm-lesson');
    await expect(article.getByRole('note')).toHaveCount(5);
    await expect(article.locator('.katex-display')).toHaveCount(1);
    await expect(article.locator('pre.shiki')).toHaveCount(1);
    await expect(article.getByRole('table')).toBeVisible();
    // The [!TIP] marker itself is never shown.
    await expect(article).not.toContainText('[!');
  });

  test('keeps a self-check answer hidden until asked', async ({ page }) => {
    await page.goto('/design/lesson');
    const answer = page.getByText('The median, because the mansion');
    await expect(answer).toBeHidden();
    await page.getByText('Show answer').click();
    await expect(answer).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`has no axe violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/design/lesson');
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});
