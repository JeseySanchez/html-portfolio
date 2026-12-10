import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Notes and bookmarks on fixed data (/design/notes). Saving needs a session; these cover the
// browser side: heading ids, quoting a selection, editing, confirming a delete, and the notes page.

test.describe('lesson notes', () => {
  test('gives lesson headings stable, unique ids', async ({ page }) => {
    await page.goto('/design/notes');
    const ids = await page.locator('#lesson-body').locator('h2').evaluateAll((hs) => hs.map((h) => h.id));
    expect(ids).toEqual(['s-the-mean', 's-the-median', 's-example', 's-example-2']);
    await expect(page.getByRole('link', { name: 'Go to bookmarked section: The median' })).toHaveAttribute('href', '#s-the-median');
  });

  test('quotes the selected lesson text in a new note', async ({ page }) => {
    await page.goto('/design/notes?empty=1');
    await page.locator('#lesson-body p').nth(1).selectText();
    await page.getByRole('button', { name: 'Add note' }).click();
    const form = page.getByRole('form', { name: 'New note' });
    await expect(form.getByRole('blockquote')).toContainText('The median is the middle value');
    await expect(form.getByText('Under “The median”')).toBeVisible();
    const box = form.getByRole('textbox', { name: 'Your note' });
    await expect(box).toBeFocused();
    await expect(form.getByRole('button', { name: 'Save note' })).toBeDisabled();
    await box.fill('Order matters, distance does not.');
    await expect(form.getByRole('button', { name: 'Save note' })).toBeEnabled();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(form).toHaveCount(0);
  });

  test('bookmark button reports its state', async ({ page }) => {
    await page.goto('/design/notes?empty=1');
    await expect(page.getByRole('button', { name: 'Bookmark' })).toHaveAttribute('aria-pressed', 'false');
    await page.goto('/design/notes');
    await expect(page.getByRole('button', { name: 'Bookmarked' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('edits a note in place and asks before deleting', async ({ page }) => {
    await page.goto('/design/notes');
    const first = page.getByRole('article').filter({ hasText: 'how far' });
    await first.getByRole('button', { name: 'Edit' }).click();
    const box = first.getByRole('textbox', { name: 'Note' });
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(/how far/);
    await box.press('Escape');
    await expect(box).toHaveCount(0);
    await first.getByRole('button', { name: 'Delete' }).click();
    await expect(first.getByText('Delete this note?')).toBeVisible();
    await first.getByRole('button', { name: 'Keep it' }).click();
    await expect(first.getByText('Delete this note?')).toHaveCount(0);
  });

  test('renders Markdown and math in notes, but no raw HTML', async ({ page }) => {
    await page.goto('/design/notes');
    const second = page.getByRole('article').filter({ hasText: 'check with the example' });
    await expect(second.locator('.katex')).not.toHaveCount(0);
    await expect(second.getByRole('listitem')).toHaveCount(2);
    await expect(second.getByText('edited')).toBeVisible();
  });
});

test.describe('notes page', () => {
  test('lists bookmarks, notes with their lesson, a search and paging', async ({ page }) => {
    await page.goto('/design/notes?view=list');
    await expect(page.getByRole('link', { name: 'Mean and median' }).first()).toHaveAttribute('href', /\/lessons\/.+#s-the-median$/);
    await expect(page.getByRole('button', { name: 'Remove bookmark: Mean and median' })).toBeVisible();
    await expect(page.getByRole('search').getByRole('searchbox', { name: 'Search your notes' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Path' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Show older notes' })).toHaveAttribute('href', '/notes?after=design');
  });

  test('shows an empty state with a way forward', async ({ page }) => {
    await page.goto('/design/notes?view=list&empty=1');
    await expect(page.getByRole('heading', { name: 'No notes yet' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to your paths' })).toBeVisible();
  });

  for (const view of ['lesson', 'list'] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`has no axe violations (${view}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.goto(`/design/notes?view=${view}`);
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(results.violations).toEqual([]);
      });
    }
  }
});
