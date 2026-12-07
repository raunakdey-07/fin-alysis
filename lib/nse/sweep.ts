/**
 * Where each run of the price snapshot job starts in the covered list.
 *
 * The job runs once per weekday (vercel.json: 10:45 UTC, Monday to Friday) and
 * refreshes one slice. The slice used to follow the calendar day, so the
 * Saturday and Sunday slices were skipped every week, and because a full sweep
 * is not a multiple of seven days, which ones rotated week to week: some
 * tickers went 31 days between refreshes (#57). Counting weekdays instead makes
 * each run start where the previous one stopped.
 */

const DAY_MS = 86_400_000;

/** Weekdays (UTC) from 1 Jan 1970 up to, not including, the day containing `nowMs`. */
export function weekdayIndex(nowMs: number): number {
  const days = Math.floor(nowMs / DAY_MS);
  const weeks = Math.floor(days / 7);
  let count = weeks * 5;
  for (let day = weeks * 7; day < days; day += 1) {
    // Day 0 was a Thursday; 0 = Sunday, 6 = Saturday.
    const weekday = (day + 4) % 7;
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

/** The index in the covered list where this run's slice starts. */
export function sliceOffset(nowMs: number, batchSize: number, total: number): number {
  if (total <= 0) return 0;
  return (weekdayIndex(nowMs) * batchSize) % total;
}
