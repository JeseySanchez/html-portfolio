import type { Metadata, Viewport } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { getAccount, getSessionUser } from '@/server/session';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Lumen', template: '%s | Lumen' },
  description: 'Learn anything, from your first question to real, demonstrated skill.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f8f6' },
    { media: '(prefers-color-scheme: dark)', color: '#14201f' },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Apply the learner's appearance preferences on the server so there is no flash of the wrong theme.
  let theme: 'system' | 'light' | 'dark' = 'system';
  let reducedMotion = false;
  let fontScale = 1;
  const user = await getSessionUser();
  if (user) {
    const state = await getAccount(user.id).catch(() => null);
    if (state) {
      theme = state.preferences.theme;
      reducedMotion = state.preferences.reduced_motion;
      fontScale = state.preferences.font_scale;
    }
  }
  return (
    <html lang="en" data-theme={theme} data-reduced-motion={reducedMotion ? 'true' : undefined} style={{ '--lm-font-scale': fontScale } as CSSProperties}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
