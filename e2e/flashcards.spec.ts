import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Flashcards on fixed data (/design/flashcards). Saving and scheduling need a session and are
// covered by the database tests; these cover the browser side: the review flow and its keyboard
// shortcuts, cloze rendering, the card list and the card composer.

test.describe('flashcard review', () => {
  test('reveals the answer, shows interval previews and moves through the session by keyboard', async ({ page }) => {
    await page.goto('/design/flashcards?view=review');
    await expect(page.getByText('3 cards left')).toBeVisible();
    await expect(page.getByText('Answer', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Show answer/ })).toBeFocused();

    await page.keyboard.press('Space');
    await expect(page.getByText('How far the extreme values are')).toBeVisible();
    const ratings = page.getByRole('group', { name: 'How well did you remember it?' });
    await expect(ratings.getByRole('button')).toHaveCount(4);
    await expect(ratings.getByRole('button', { name: /^Good/ })).toContainText('11 days');

    await page.keyboard.press('3');
    await expect(page.getByText('2 cards left')).toBeVisible();
    // The second card is a cloze card: a gap before revealing, the hidden word after.
    await expect(page.locator('.lm-cloze strong').first()).toHaveText('[ … ]');
    await page.getByRole('button', { name: /Show answer/ }).click();
    await expect(page.locator('.lm-cloze strong').last()).toHaveText('mean');
    await expect(page.locator('.katex').first()).toBeVisible();
    await ratings.getByRole('button', { name: /^Again/ }).click();

    await page.keyboard.press('Enter');
    await page.keyboard.press('4');
    await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
    await expect(page.getByText('You reviewed 3 cards, and 1 will come back soon')).toBeVisible();
  });

  test('ignores rating keys until the answer is shown', async ({ page }) => {
    await page.goto('/design/flashcards?view=review');
    await page.keyboard.press('3');
    await expect(page.getByText('3 cards left')).toBeVisible();
  });

  test('review screen has no accessibility violations', async ({ page }) => {
    await page.goto('/design/flashcards?view=review');
    await page.keyboard.press('Space');
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test('a card from a notebook shows its passage after the answer', async ({ page }) => {
    await page.goto('/design/flashcards?view=review-source');
    await expect(page.getByRole('link', { name: /Statistics reading/ })).toHaveAttribute('href', /\/notebooks\/[^/]+\/practice$/);
    await expect(page.getByRole('link', { name: 'Open at this passage' })).toHaveCount(0);
    await page.getByRole('button', { name: /Show answer/ }).click();
    const open = page.getByRole('link', { name: 'Open at this passage' });
    await expect(open).toHaveAttribute('href', /\/sources\/[^?]+\?at=3105&len=67/);
    await expect(page.getByText('For skewed data such as incomes or house prices, report the median.')).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test('says when nothing is due', async ({ page }) => {
    await page.goto('/design/flashcards?view=empty');
    await expect(page.getByRole('heading', { name: 'No flashcards yet' })).toBeVisible();
    await expect(page.getByText('Your next card is due in 3 hours.')).toBeVisible();
  });
});

test.describe('flashcard cards', () => {
  test('lesson section expands its cards and opens the composer', async ({ page }) => {
    await page.goto('/design/flashcards?view=lesson');
    await expect(page.getByRole('article')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show all 4 cards' }).click();
    await expect(page.getByRole('article')).toHaveCount(4);
    await expect(page.getByRole('link', { name: 'Review this path’s cards' })).toHaveAttribute('href', /\/flashcards\/review\?path=/);

    await page.getByRole('button', { name: 'Add a card' }).click();
    const form = page.getByRole('form', { name: 'New card' });
    await expect(form.getByRole('textbox', { name: 'Front' })).toBeFocused();
    await expect(form.getByRole('button', { name: 'Add card' })).toBeDisabled();
    await form.getByRole('textbox', { name: 'Front' }).fill('What is the mode?');
    await expect(form.getByRole('button', { name: 'Add card' })).toBeDisabled();
    await form.getByRole('textbox', { name: 'Back' }).fill('The most common value');
    await expect(form.getByRole('button', { name: 'Add card' })).toBeEnabled();

    await form.getByText('Fill in the gap').click();
    await expect(form.getByRole('textbox', { name: 'Sentence' })).toBeVisible();
    await expect(form.getByText('{{double braces}}')).toBeVisible();
    await form.getByRole('button', { name: 'Done' }).click();
    await expect(form).toHaveCount(0);
  });

  test('deck page edits in place and asks before deleting', async ({ page }) => {
    await page.goto('/design/flashcards?view=deck');
    const first = page.getByRole('article').first();
    await expect(first.getByText('Due now')).toBeVisible();
    await first.getByRole('button', { name: 'Edit' }).click();
    const box = first.getByRole('textbox', { name: 'Front' });
    await expect(box).toBeFocused();
    await box.press('Escape');
    await expect(box).toHaveCount(0);
    await first.getByRole('button', { name: 'Delete' }).click();
    await expect(first.getByText('Delete this card and its review history?')).toBeVisible();
    await first.getByRole('button', { name: 'Keep it' }).click();
    await expect(page.getByRole('article').last().getByRole('button', { name: 'Unsuspend' })).toBeVisible();
  });

  test('deck overview has no accessibility violations', async ({ page }) => {
    await page.goto('/design/flashcards?view=decks');
    await expect(page.getByText('29 cards to review')).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
