import type { HomeView } from '@/lib/home-types';
import { plural } from '@/lib/paths';

const weekday = (day: string) =>
  new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(`${day}T12:00:00Z`),
  );
const longDay = (day: string) =>
  new Intl.DateTimeFormat('en', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`));

/**
 * The last seven days (F15): minutes against the weekly target as a meter, minutes per day as
 * columns (one series, the accent), and a table of the same numbers for screen readers.
 */
export function WeekPanel({
  week,
  streak,
}: {
  week: HomeView['week'];
  streak: HomeView['streak'];
}) {
  const max = Math.max(30, ...week.days.map((d) => d.minutes));
  const share = week.targetMinutes > 0 ? Math.min(1, week.minutes / week.targetMinutes) : 0;
  const today = week.days.at(-1)!.day;
  return (
    <section
      aria-labelledby="week"
      className="rounded-panel border border-line bg-surface p-5 sm:p-6"
    >
      <h2 id="week" className="text-sm font-medium text-ink-muted">
        Your last 7 days
      </h2>
      <p className="mt-2">
        <span className="text-3xl font-semibold tracking-[-0.02em]">{week.minutes}</span>
        <span className="text-ink-muted"> of {week.targetMinutes} minutes</span>
      </p>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-accent-soft"
        role="meter"
        aria-label="Minutes studied against your weekly target"
        aria-valuemin={0}
        aria-valuemax={week.targetMinutes}
        aria-valuenow={Math.min(week.minutes, week.targetMinutes)}
        aria-valuetext={`${week.minutes} of ${week.targetMinutes} minutes`}
      >
        <div className="h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
      </div>

      {week.minutes === 0 && week.activeDays === 0 ? (
        <p className="mt-5 text-sm text-ink-muted">
          Nothing yet in the last 7 days. Time you spend reading, reviewing cards and answering
          quizzes shows up here, day by day.
        </p>
      ) : (
        <>
          <div
            aria-hidden
            className="mt-6 grid h-24 grid-cols-7 items-end gap-0.5 border-b border-line"
          >
            {week.days.map((d) => (
              <div key={d.day} className="group relative flex h-full items-end justify-center">
                {d.minutes > 0 && (
                  <div
                    className="w-full max-w-6 rounded-t-[4px] bg-accent"
                    style={{ height: `${Math.max(4, (d.minutes / max) * 100)}%` }}
                  />
                )}
                <span className="pointer-events-none absolute bottom-full mb-1 hidden whitespace-nowrap rounded-control border border-line bg-surface px-2 py-1 text-xs text-ink shadow-sm group-hover:block">
                  {d.minutes} min
                </span>
              </div>
            ))}
          </div>
          <div
            aria-hidden
            className="mt-1.5 grid grid-cols-7 gap-0.5 text-center text-xs text-ink-subtle"
          >
            {week.days.map((d) => (
              <span key={d.day} className={d.day === today ? 'font-medium text-ink' : undefined}>
                {d.day === today ? 'Today' : weekday(d.day)}
              </span>
            ))}
          </div>
          <table className="sr-only">
            <caption>Minutes studied per day</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Minutes</th>
              </tr>
            </thead>
            <tbody>
              {week.days.map((d) => (
                <tr key={d.day}>
                  <th scope="row">
                    {d.day === today ? `Today, ${longDay(d.day)}` : longDay(d.day)}
                  </th>
                  <td>{d.minutes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-ink-muted">Days studied</dt>
          <dd className="font-medium">{week.activeDays} of 7</dd>
        </div>
        {streak && (
          <div>
            <dt className="text-ink-muted">Streak</dt>
            <dd className="font-medium">
              {streak.days === 0 ? 'Starts with your next session' : plural(streak.days, 'day')}
              {streak.days > 0 && !streak.includesToday && (
                <span className="font-normal text-ink-muted">, study today to keep it</span>
              )}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-ink-muted">Cards reviewed</dt>
          <dd className="font-medium">{week.reviews}</dd>
        </div>
        <div>
          <dt className="text-ink-muted">Lessons finished</dt>
          <dd className="font-medium">{week.lessonsCompleted}</dd>
        </div>
      </dl>
    </section>
  );
}
