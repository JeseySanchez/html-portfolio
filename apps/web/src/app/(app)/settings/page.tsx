import { Button, Notice } from '@lumen/ui';
import type { Metadata } from 'next';
import { DeleteAccount, PreferencesForm, ProfileForm } from '@/components/settings/settings-forms';
import { requireOnboardedUser } from '@/server/session';

export const metadata: Metadata = { title: 'Settings' };

const exportMessages: Record<string, string> = {
  limited: 'You’ve downloaded your data several times today. You can download it again tomorrow.',
  failed: 'Your data couldn’t be prepared. Please try again in a few minutes.',
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ export?: string }> }) {
  const { profile, preferences, user } = await requireOnboardedUser();
  const exportError = exportMessages[(await searchParams).export ?? ''];

  return (
    <>
      <h1 className="text-3xl font-semibold">Settings</h1>

      <section aria-labelledby="profile" className="mt-12 max-w-2xl">
        <h2 id="profile" className="text-xl font-semibold">
          Profile
        </h2>
        <p className="mt-1 text-sm text-ink-muted">Signed in as {user.email}</p>
        <div className="mt-6">
          <ProfileForm displayName={profile.display_name ?? ''} timezone={profile.timezone} timeZones={Intl.supportedValuesOf('timeZone')} />
        </div>
      </section>

      <section aria-labelledby="preferences" className="mt-14 max-w-2xl border-t border-line pt-10">
        <h2 id="preferences" className="sr-only">
          Preferences
        </h2>
        <PreferencesForm
          values={{
            explanationStyle: preferences.explanation_style,
            weeklyMinutesTarget: preferences.weekly_minutes_target,
            sessionLengthMin: preferences.session_length_min,
            gamificationEnabled: preferences.gamification_enabled,
            reducedMotion: preferences.reduced_motion,
            fontScale: preferences.font_scale,
            theme: preferences.theme,
            desiredRetention: preferences.desired_retention,
          }}
        />
      </section>

      <section aria-labelledby="data" className="mt-14 max-w-2xl border-t border-line pt-10">
        <h2 id="data" className="text-xl font-semibold">
          Your data
        </h2>
        <p className="mt-2 text-ink-muted">Download a copy of everything Lumen stores about you, or delete your account and all of its data.</p>
        {exportError && (
          <Notice tone="error" className="mt-4">
            {exportError}
          </Notice>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          <form action="/settings/export" method="post">
            <Button type="submit" variant="secondary">
              Download my data
            </Button>
          </form>
          <DeleteAccount />
        </div>
      </section>
    </>
  );
}
