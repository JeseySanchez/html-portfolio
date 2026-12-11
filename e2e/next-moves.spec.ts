import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// "Your next move" on fixed learner data (/design/next-moves), ranked by the real scorer. Gathering
// the data and logging recommendations need a session and are covered by the database tests.

test.describe('your next move', () => {
  test('puts a weak prerequisite first, with its reason and the alternatives', async ({ page }) => {
    await page.goto('/design/next-moves?view=gap');
    const section = page.getByRole('region', { name: 'Your next move' });
    await expect(section.getByText('Revisit for loops')).toBeVisible();
    await expect(section.getByText('“Looping with while” builds on for loops, and you got 1 of your last 4 answers on it right.')).toBeVisible();
    await expect(section.getByRole('link', { name: 'Go to the lesson' })).toHaveAttribute('href', '/lessons/00000000-0000-4000-8000-000000000111');
    const alternatives = section.getByRole('listitem');
    await expect(alternatives).toHaveCount(3);
    await expect(section.getByRole('link', { name: 'Take the Python basics test' })).toHaveAttribute('href', /\/paths\/.+#test-/);
    await expect(section.getByText('Your best score so far is 50%.')).toBeVisible();
  });

  test('suggests the next lesson, or a large review backlog first', async ({ page }) => {
    await page.goto('/design/next-moves?view=lesson');
    await expect(page.getByText('Continue “Looping with while”')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Continue lesson' })).toBeVisible();
    await page.goto('/design/next-moves?view=review');
    await expect(page.getByText('Review 28 due cards')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Review cards' })).toHaveAttribute('href', /\/flashcards\/review\?path=/);
  });

  test('says when the path is finished', async ({ page }) => {
    await page.goto('/design/next-moves?view=complete');
    await expect(page.getByText('You’ve finished this path.')).toBeVisible();
  });

  test('has no accessibility violations', async ({ page }) => {
    await page.goto('/design/next-moves?view=gap');
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
