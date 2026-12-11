import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// A lesson quiz on fixed data (/design/assessment): the answer form, answered questions and the result.

test.describe('assessment', () => {
  test('shows answered questions with verdicts and the current question as a form', async ({ page }) => {
    await page.goto('/design/assessment?state=progress');
    const items = page.getByRole('list', { name: 'Questions' }).locator('> li');
    await expect(items).toHaveCount(3);
    await expect(page.getByText('Correct', { exact: true })).toBeVisible();
    await expect(page.getByText('Not quite')).toBeVisible();
    // Later questions stay hidden until the current one is answered.
    await expect(page.getByText('least')).toHaveCount(0);

    const form = page.getByRole('form', { name: 'Your answer' });
    const check = form.getByRole('button', { name: 'Check answer' });
    await expect(check).toBeDisabled();
    await form.getByRole('textbox', { name: 'Your answer for the blank' }).fill('range');
    await expect(check).toBeEnabled();
  });

  test('marks the chosen and the correct option for a multiple-choice answer', async ({ page }) => {
    await page.goto('/design/assessment?state=done');
    await expect(page.getByRole('heading', { name: /4 of 5 correct/ })).toBeVisible();
    await expect(page.getByText('(your answer, correct answer)')).toHaveCount(2);
    await expect(page.getByRole('list', { name: 'What a good answer covers' }).getByRole('listitem')).toHaveCount(3);
    await expect(page.getByText('Earlier scores: 40%')).toBeVisible();
  });

  test('starts with an introduction and a start button', async ({ page }) => {
    await page.goto('/design/assessment?state=start');
    await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Questions' })).toHaveCount(0);
  });

  test('a quiz from sources links each answer to its passage', async ({ page }) => {
    await page.goto('/design/assessment?state=source');
    await expect(page.getByText('Quiz from your sources')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Statistics reading' }).first()).toHaveAttribute('href', /\/notebooks\/[^/]+$/);
    await expect(page.getByRole('link', { name: 'Open at this passage' })).toHaveCount(4);
    await expect(page.getByRole('link', { name: 'Open at this passage' }).first()).toHaveAttribute('href', /\?at=1200&len=/);
    await expect(page.getByText('This source was removed from the notebook.')).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Back to cards and quizzes' })).toBeVisible();
  });

  for (const state of ['progress', 'done', 'source'] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`has no axe violations (${state}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.goto(`/design/assessment?state=${state}`);
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(results.violations).toEqual([]);
      });
    }
  }
});
