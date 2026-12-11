/** Greeting for the learner's local time of day. */
export function greeting(timeZone: string, now = new Date()): string {
  let hour = now.getUTCHours();
  try {
    hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now));
  } catch {
    // fall back to UTC
  }
  if (hour < 5) return 'Good evening';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function formatMinutes(total: number): string {
  if (total < 60) return `${total} minutes`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hours = `${h} ${h === 1 ? 'hour' : 'hours'}`;
  return m ? `${hours} ${m} minutes` : hours;
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
}

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** "8 Dec 2026" (UTC, so server and browser render the same text). */
export const formatShortDate = (d: Date | string) => shortDate.format(new Date(d));

/** "in 5 minutes", "in 3 hours", "tomorrow", "in 4 days" (relative to `now`). */
export function formatDueIn(due: Date | string, now: number): string {
  const ms = new Date(due).getTime() - now;
  if (ms <= 60_000) return 'now';
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 24) return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(ms / 86_400_000);
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}
