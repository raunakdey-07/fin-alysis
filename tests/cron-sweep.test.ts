/**
 * #57: the snapshot job's slice followed the calendar day, so weekend slices
 * were skipped and some tickers waited 31 days for a refresh.
 */
import { describe, expect, it } from 'vitest';
import { sliceOffset, weekdayIndex } from '@/lib/nse/sweep';
import { COVERED_SYMBOLS } from '@/lib/symbol-resolver';

const DAY = 86_400_000;
const BATCH = 300;
const TOTAL = COVERED_SYMBOLS.length;

/** Every weekday run at 10:45 UTC over `weeks` weeks from Monday 5 Jan 2026. */
function weekdayRuns(weeks: number): number[] {
  const start = Date.UTC(2026, 0, 5, 10, 45);
  const runs: number[] = [];
  for (let day = 0; day < weeks * 7; day += 1) {
    const at = start + day * DAY;
    const weekday = new Date(at).getUTCDay();
    if (weekday !== 0 && weekday !== 6) runs.push(at);
  }
  return runs;
}

/** The longest stretch, in days, any ticker waits between refreshes. */
function longestGapDays(offsetAt: (at: number) => number): number {
  const lastSeen = new Array<number | null>(TOTAL).fill(null);
  let longest = 0;
  for (const at of weekdayRuns(16)) {
    const offset = offsetAt(at);
    for (let index = 0; index < BATCH; index += 1) {
      const ticker = (offset + index) % TOTAL;
      const previous = lastSeen[ticker];
      if (previous !== null) longest = Math.max(longest, (at - previous) / DAY);
      lastSeen[ticker] = at;
    }
  }
  return longest;
}

describe('the snapshot sweep', () => {
  it('starts each weekday run where the previous one stopped', () => {
    const runs = weekdayRuns(3);
    for (let index = 1; index < runs.length; index += 1) {
      expect(sliceOffset(runs[index], BATCH, TOTAL)).toBe(
        (sliceOffset(runs[index - 1], BATCH, TOTAL) + BATCH) % TOTAL
      );
    }
  });

  it('refreshes every ticker within two weeks', () => {
    expect(longestGapDays((at) => sliceOffset(at, BATCH, TOTAL))).toBeLessThanOrEqual(14);
  });

  it('is what the calendar-day slice got wrong', () => {
    const calendarDay = (at: number) => (Math.floor(at / DAY) * BATCH) % TOTAL;
    expect(longestGapDays(calendarDay)).toBeGreaterThan(14);
  });

  it('counts weekdays only', () => {
    const monday = Date.UTC(2026, 11, 7, 10, 45);
    expect(weekdayIndex(monday + DAY) - weekdayIndex(monday)).toBe(1);
    // Friday to the next Monday is one step, not three.
    const friday = Date.UTC(2026, 11, 11, 10, 45);
    expect(weekdayIndex(friday + 3 * DAY) - weekdayIndex(friday)).toBe(1);
    expect(weekdayIndex(0)).toBe(0);
  });

  it('is safe with an empty list', () => {
    expect(sliceOffset(Date.now(), BATCH, 0)).toBe(0);
  });
});
