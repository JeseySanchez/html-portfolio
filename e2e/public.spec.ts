import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Public surface only. Signed-in flows need a running Supabase Auth stack (see docs/FEATURE_STATUS.md).

test.describe('landing page', () => {
  test('explains the product and links to sign-in', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn anything');
    await page.getByRole('link', { name: 'Start learning' }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole('heading', { name: 'Sign in to Lumen' })).toBeVisible();
  });

  test('sends security headers with a nonce-based CSP', async ({ request }) => {
    const res = await request.get('/');
    const headers = res.headers();
    expect(headers['content-security-policy']).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });
});

test.describe('sign-in', () => {
  test('rejects an invalid email without contacting the auth server', async ({ page }) => {
    await page.goto('/sign-in');
    const email = page.getByLabel('Email address');
    await email.fill('not-an-email');
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(page.getByText('Enter a valid email address').first()).toBeVisible();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveValue('not-an-email');
  });

  test('shows a clear message for an expired link', async ({ page }) => {
    await page.goto('/sign-in?error=link');
    await expect(page.getByText('That sign-in link is invalid or has expired.')).toBeVisible();
  });

  test('hides Google sign-in unless it is configured', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);
  });
});

test.describe('protected routes', () => {
  for (const path of ['/home', '/goals', '/settings', '/onboarding', '/paths', '/paths/new', '/subjects', '/lessons/00000000-0000-4000-8000-000000000000', '/assessments/00000000-0000-4000-8000-000000000000', '/notes', '/flashcards', '/flashcards/review', '/flashcards/00000000-0000-4000-8000-000000000000', '/paths/00000000-0000-4000-8000-000000000000/understanding']) {
    test(`${path} redirects signed-out visitors to sign-in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=${encodeURIComponent(path).replace('/', '%2F')}$`));
    });
  }

  test('an off-site next parameter is ignored', async ({ page }) => {
    await page.goto('/sign-in?next=//evil.example');
    await expect(page.locator('input[name="next"]')).toHaveValue('/home');
  });

  test('generation status needs a session', async ({ request }) => {
    const res = await request.get('/api/generations/00000000-0000-4000-8000-000000000000', { maxRedirects: 0 });
    expect(res.status()).toBe(401);
    expect(res.headers()['cache-control']).toContain('no-store');
  });

  test('lesson APIs need a session and reject cross-site writes', async ({ request }) => {
    const id = '00000000-0000-4000-8000-000000000000';
    expect((await request.get(`/api/lessons/${id}/live`)).status()).toBe(401);
    expect((await request.post(`/api/lessons/${id}/activity`, { data: { seconds: 10, position: 0 } })).status()).toBe(403);
    expect((await request.post(`/api/lessons/${id}/activity`, { data: { seconds: 10, position: 0 }, headers: { origin: 'https://evil.example' } })).status()).toBe(403);
    // Tutor: reading needs a session; writing also needs a same-origin request.
    expect((await request.get(`/api/tutor/${id}`)).status()).toBe(401);
    expect((await request.post(`/api/tutor/${id}/messages`, { data: { content: 'hi', mode: 'socratic' }, headers: { origin: 'https://evil.example' } })).status()).toBe(403);
    expect((await request.delete(`/api/tutor/${id}`, { headers: { origin: 'https://evil.example' } })).status()).toBe(403);
    expect((await request.post('/api/tutor/feedback', { data: { messageId: id, feedback: 1 }, headers: { origin: 'https://evil.example' } })).status()).toBe(403);
  });

  test('sign-out rejects cross-site posts', async ({ request }) => {
    const res = await request.post('/auth/sign-out', { headers: { origin: 'https://evil.example' }, maxRedirects: 0 });
    expect(res.status()).toBe(403);
  });
});

test.describe('accessibility', () => {
  for (const path of ['/', '/sign-in', '/sign-in?error=link']) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`${path} has no axe violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.goto(path);
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      });
    }
  }
});
