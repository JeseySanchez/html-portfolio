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

  test('a lesson from sources shows citation chips, explanation beyond the sources, and the sources', async ({ page }) => {
    await page.goto('/design/lesson?view=cited');
    const article = page.locator('article.lm-lesson');
    await expect(article).not.toContainText('[[');
    const chips = article.getByRole('link', { name: 'Source 1: Molecular biology of the cell, chapter 11, page 612' });
    await expect(chips).toHaveCount(2);
    await expect(chips.first()).toHaveAttribute('href', /^\/sources\/[0-9a-f-]+\?at=\d+&len=\d+$/);
    // A removed source keeps its number but no link; a citation that didn't check out is marked.
    await expect(article.getByText('(Source 2: Old lecture handout, pages 3–4, removed from the notebook)')).toBeAttached();
    await expect(article.getByText('(not confirmed by your sources)')).toBeAttached();
    await expect(article.locator('p.lm-beyond')).toContainText('Beyond your sources:');
    const sources = page.getByRole('region', { name: 'Sources' });
    await expect(sources.getByRole('link', { name: 'Open at this passage' })).toHaveCount(1);
    await expect(sources.getByText('This source was removed from the notebook.')).toBeVisible();
  });

  for (const [view, scheme] of [
    ['', 'light'],
    ['', 'dark'],
    ['cited', 'light'],
    ['cited', 'dark'],
  ] as const) {
    test(`has no axe violations (${view || 'sample'}, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto(`/design/lesson${view ? `?view=${view}` : ''}`);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});
