import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The tutor panel on /design/tutor. The tutor API is answered here, so these tests cover the real
// client: loading, streaming NDJSON, modes, quotes, feedback, errors and clearing.

const LESSON = '00000000-0000-4000-8000-000000000001';
const view = (messages: unknown[] = []) => ({
  available: true,
  messages,
  suggestions: ['What is the most important idea in “Mean and median”?', 'Quiz me with one question on this lesson.'],
  full: false,
});

async function mockConversation(page: Page, body = view()) {
  await page.route(`**/api/tutor/${LESSON}`, (route) =>
    route.request().method() === 'DELETE' ? route.fulfill({ status: 204 }) : route.fulfill({ json: body }),
  );
}

function ndjson(events: unknown[]) {
  return events.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

test.describe('tutor panel', () => {
  test('streams an answer in the chosen mode with the selected text attached', async ({ page }) => {
    await mockConversation(page);
    let sent: Record<string, unknown> | null = null;
    await page.route(`**/api/tutor/${LESSON}/messages`, async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({
        contentType: 'application/x-ndjson',
        body: ndjson([
          { type: 'start', userMessageId: 'u1', assistantMessageId: 'a1' },
          { type: 'delta', text: 'What happens to the **mean** ' },
          { type: 'delta', text: 'if one value is $1000$?' },
          { type: 'done', status: 'complete' },
        ]),
      });
    });
    await page.goto('/design/tutor');
    // Select part of the lesson, then open the tutor.
    await page.getByText('The median is the middle value', { exact: false }).selectText();
    await page.getByRole('button', { name: 'Ask the tutor' }).click();
    const panel = page.getByRole('dialog', { name: 'Tutor' });
    await expect(panel.getByRole('list', { name: 'Suggested questions' })).toBeVisible();
    await expect(panel.getByText('Asking about the selected text')).toBeAttached();

    await panel.getByText('Socratic').click();
    await panel.getByLabel('Your question').fill('Why does the median not move?');
    await panel.getByLabel('Your question').press('Enter');

    await expect(panel.getByRole('log')).toContainText('What happens to the mean if one value is');
    await expect(panel.locator('.katex')).toHaveCount(1);
    expect(sent).toMatchObject({ content: 'Why does the median not move?', mode: 'socratic' });
    expect(String(sent!['quote'])).toContain('The mean adds every value');
    await expect(panel.getByRole('button', { name: 'Helpful', exact: true })).toBeVisible();
    await expect(panel.getByLabel('Your question')).toHaveValue('');
  });

  test('shows a safe error and lets the learner ask again', async ({ page }) => {
    await mockConversation(page);
    let calls = 0;
    await page.route(`**/api/tutor/${LESSON}/messages`, async (route) => {
      calls++;
      if (calls === 1) {
        await route.fulfill({ status: 429, json: { error: 'rate_limited', message: 'You have sent the tutor a lot of messages in the last hour.' } });
        return;
      }
      await route.fulfill({
        contentType: 'application/x-ndjson',
        body: ndjson([
          { type: 'start', userMessageId: 'u1', assistantMessageId: 'a1' },
          { type: 'error', message: 'The tutor is busy right now. Please try again in a moment.' },
        ]),
      });
    });
    await page.goto('/design/tutor');
    await page.getByRole('button', { name: 'Ask the tutor' }).click();
    const panel = page.getByRole('dialog', { name: 'Tutor' });
    await panel.getByLabel('Your question').fill('Hello');
    await panel.getByRole('button', { name: 'Send' }).click();
    await expect(panel.getByText('a lot of messages in the last hour')).toBeVisible();
    // Nothing was sent, so the question stays in the box.
    await expect(panel.getByLabel('Your question')).toHaveValue('Hello');

    await panel.getByRole('button', { name: 'Send' }).click();
    await expect(panel.getByText('The tutor is busy right now')).toBeVisible();
    await expect(panel.getByText('This answer didn’t finish.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Ask again' })).toBeVisible();
  });

  test('rates answers, clears the conversation, and closes with Escape', async ({ page }) => {
    await mockConversation(
      page,
      view([
        { id: 'u1', role: 'user', content: 'What is a mean?', mode: 'explain_simply', quote: null, status: 'complete', feedback: null },
        { id: 'a1', role: 'assistant', content: 'Share everything out equally.', mode: 'explain_simply', quote: null, status: 'complete', feedback: null },
      ]),
    );
    let rating: unknown = undefined;
    await page.route('**/api/tutor/feedback', async (route) => {
      rating = route.request().postDataJSON();
      await route.fulfill({ status: 204 });
    });
    await page.goto('/design/tutor');
    const trigger = page.getByRole('button', { name: 'Ask the tutor' });
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Tutor' });
    await expect(panel.getByText('Share everything out equally.')).toBeVisible();

    await panel.getByRole('button', { name: 'Helpful', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Helpful', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(rating).toEqual({ messageId: 'a1', feedback: 1 });

    await panel.getByRole('button', { name: 'Clear conversation' }).click();
    await panel.getByRole('button', { name: 'Delete' }).click();
    await expect(panel.getByText('Share everything out equally.')).toBeHidden();
    await expect(panel.getByRole('list', { name: 'Suggested questions' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`has no axe violations with a conversation open (${scheme})`, async ({ page }) => {
      await mockConversation(
        page,
        view([
          { id: 'u1', role: 'user', content: 'What is a mean?', mode: 'socratic', quote: 'The mean adds every value', status: 'complete', feedback: null },
          { id: 'a1', role: 'assistant', content: 'What would you get if you **shared** 10 sweets between 2 people?', mode: 'socratic', quote: null, status: 'complete', feedback: 1 },
        ]),
      );
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/design/tutor');
      await page.getByRole('button', { name: 'Ask the tutor' }).click();
      await expect(page.getByText('shared', { exact: true })).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});
