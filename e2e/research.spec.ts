import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Research Lab screens on fixed data (/design/research). Uploading, processing and reading real
// sources need a session and Storage, and are covered by the database tests.

test.describe('research lab', () => {
  test('lists notebooks and offers to make one', async ({ page }) => {
    await page.goto('/design/research');
    await expect(page.getByRole('link', { name: /Cell biology/ })).toHaveAttribute('href', /\/notebooks\//);
    await expect(page.getByText('5 sources, 18 MB.')).toBeVisible();
    await page.getByRole('button', { name: 'New notebook' }).click();
    const dialog = page.getByRole('dialog', { name: 'New notebook' });
    await expect(dialog.getByLabel('Title')).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await page.goto('/design/research?view=empty');
    await expect(page.getByText('No notebooks yet')).toBeVisible();
  });

  test('shows each source’s status, with the reason when one failed', async ({ page }) => {
    await page.goto('/design/research?view=processing');
    const sources = page.getByRole('region', { name: 'Sources' });
    await expect(sources.getByRole('listitem')).toHaveCount(5);
    await expect(sources.getByRole('link', { name: 'Week 3 lecture notes' })).toHaveAttribute('href', /\/sources\//);
    await expect(sources.getByText('Splitting into passages (60%)')).toBeVisible();
    await expect(sources.getByText(/no text layer/)).toBeVisible();
    await expect(sources.getByRole('button', { name: 'Try again' })).toBeVisible();
    // A source being processed can't be removed or opened yet.
    await expect(sources.getByRole('link', { name: 'Membrane transport slides' })).toHaveCount(0);
    await expect(sources.getByRole('button', { name: 'Remove Membrane transport slides' })).toHaveCount(0);

    await sources.getByRole('button', { name: 'Remove Osmosis, in my own words' }).click();
    await expect(page.getByRole('dialog', { name: 'Remove this source?' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep it' }).click();

    await page.getByRole('button', { name: 'Paste text' }).click();
    const paste = page.getByRole('dialog', { name: 'Paste text' });
    await expect(paste.getByLabel('Text')).toBeVisible();
    await paste.getByRole('button', { name: 'Cancel' }).click();

    const adder = page.getByRole('region', { name: 'Add sources' });
    await expect(adder.locator('input[type=file]')).toHaveAttribute('accept', /\.pdf/);
  });

  test('flags an unsupported file before uploading it', async ({ page }) => {
    await page.goto('/design/research?view=notebook');
    await page.locator('input[type=file]').setInputFiles({ name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
    await expect(page.getByRole('list', { name: 'Uploads' }).getByText('Lumen reads PDF, Word (.docx), text and Markdown files.')).toBeVisible();
  });

  test('opens a source at the highlighted passage', async ({ page }) => {
    await page.goto('/design/research?view=reader');
    const mark = page.locator('mark#passage');
    await expect(mark).toHaveText(/Active transport uses energy/);
    await expect(mark).toBeFocused();
    await expect(page.getByRole('navigation', { name: 'Pages', exact: true }).getByText('Page 12 of 38')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Page 13' }).first()).toHaveAttribute('href', /\?part=13$/);
    await expect(page.getByRole('navigation', { name: 'Contents' }).getByRole('link', { name: 'Membrane transport' })).toHaveAttribute('aria-current', 'location');

    await page.goto('/design/research?view=pending-reader');
    await expect(page.getByText('This source is still being processed.', { exact: false })).toBeVisible();
  });

  for (const [view, scheme] of [
    ['', 'light'],
    ['processing', 'light'],
    ['notebook', 'dark'],
    ['reader', 'light'],
    ['reader', 'dark'],
  ] as const) {
    test(`has no accessibility violations (${view || 'list'}, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/design/research${view ? `?view=${view}` : ''}`);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
