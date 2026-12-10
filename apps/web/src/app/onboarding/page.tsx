import { goalsService } from '@lumen/core';
import { todayIn } from '@lumen/core/domain';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OnboardingForm } from '@/components/onboarding/onboarding-form';
import { Wordmark } from '@/components/shell/wordmark';
import { aiEnabled, serviceContext } from '@/server/context';
import { getAccount, requireUser } from '@/server/session';

export const metadata: Metadata = { title: 'Get started' };

export default async function OnboardingPage() {
  const user = await requireUser();
  const state = await getAccount(user.id);
  if (state.onboarded) redirect('/home');
  const subjects = await goalsService.listSubjects(serviceContext(), user.id);

  return (
    <div className="mx-auto min-h-dvh max-w-2xl px-6 py-6">
      <Wordmark href="/onboarding" />
      <main className="pb-24 pt-12">
        <h1 className="text-3xl font-semibold">Let’s set up your learning</h1>
        <p className="mt-3 max-w-[56ch] text-ink-muted">Three short steps. You can change any of this later in Settings.</p>
        <OnboardingForm
          subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
          aiEnabled={aiEnabled()}
          minDate={todayIn('UTC')}
          timeZones={Intl.supportedValuesOf('timeZone')}
        />
      </main>
    </div>
  );
}
