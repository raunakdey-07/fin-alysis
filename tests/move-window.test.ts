/**
 * #23: "Recent movement" must end where "Today's move" starts.
 *
 * It ran to the last populated close: yesterday's during the session, today's
 * after it. So after 15:30 the day's move was counted twice.
 */
import { describe, expect, it } from 'vitest';
import { parseYahooChartResult, windowChangePercent } from '@/lib/yahoo';
import { YAHOO_INFY_LIVE, YAHOO_MARKET_CLOSED } from './fixtures/yahoo';

const pct = (from: number, to: number) => ((to - from) / from) * 100;

describe('the recent-movement window', () => {
  it('ends at the previous close during the session', () => {
    // [1029.4, 1020.5, 1014.5, 1000.2, null]: today's bar is still open.
    const quote = parseYahooChartResult(YAHOO_INFY_LIVE, 'INFY');
    expect(quote.recentChangePercent).toBeCloseTo(pct(1029.4, 1000.2), 6);
  });

  it('still ends at the previous close after the session, leaving today out', () => {
    // [2075, 2080, 2071, 2082, 2070.7]: today closed at 2070.7.
    const quote = parseYahooChartResult(YAHOO_MARKET_CLOSED, 'TCS');
    expect(quote.recentChangePercent).toBeCloseTo(pct(2075, 2082), 6);
    expect(quote.previousClose).toBeCloseTo(2082, 6);
  });

  it('gives the same window whether or not the last bar is filled in', () => {
    const open = [100, 102, 104, 106, null];
    const closed = [100, 102, 104, 106, 120];
    expect(windowChangePercent(open)).toBeCloseTo(6, 6);
    expect(windowChangePercent(closed)).toBeCloseTo(6, 6);
  });

  it('does not let a big day leak into the recent move once the market closes', () => {
    // Flat for four sessions, then +10% today.
    const closed = [100, 100, 100, 100, 110];
    expect(windowChangePercent(closed)).toBeCloseTo(0, 6);
  });

  it('skips gaps inside the window', () => {
    expect(windowChangePercent([100, null, 103, 105, null])).toBeCloseTo(5, 6);
    expect(windowChangePercent([null, 100, null, 110, 99])).toBeCloseTo(10, 6);
  });

  it('gives nothing when fewer than two closes come before today', () => {
    expect(windowChangePercent([100, 105])).toBeNull();
    expect(windowChangePercent([100, null])).toBeNull();
    expect(windowChangePercent([null, null, 100])).toBeNull();
    expect(windowChangePercent([])).toBeNull();
    expect(windowChangePercent(undefined)).toBeNull();
  });
});
