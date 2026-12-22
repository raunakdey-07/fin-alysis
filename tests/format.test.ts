import { describe, expect, it } from 'vitest';
import {
  describePriceFreshness,
  formatDuration,
  isQuoteFromOpenSession,
  formatMultiple,
  formatPercent,
  formatRupees,
  formatSignedPercent,
} from '@/lib/format';

// Mid-session on a Monday, so a live or freshly cached quote is current.
const QUOTED_AT = '2026-09-28T05:30:00.000Z'; // 11:00 IST
const FETCHED_AT = '2026-09-28T05:32:00.000Z';

describe('freshness wording', () => {
  it('names the exchange timestamp for a live quote', () => {
    const described = describePriceFreshness({
      quotedAt: QUOTED_AT,
      fetchedAt: FETCHED_AT,
      freshness: { kind: 'live', ageMs: 120_000 },
    });

    expect(described.label).toMatch(/^Accurate as of /);
    expect(described.label).toContain('IST');
    expect(described.tone).toBe('live');
  });

  /**
   * When the provider gives no quote time, the page must not borrow the fetch
   * time and present it as when the exchange recorded the price.
   */
  it('says when it fetched rather than implying a quote time', () => {
    const described = describePriceFreshness({
      quotedAt: null,
      fetchedAt: FETCHED_AT,
      freshness: { kind: 'live', ageMs: null },
    });

    expect(described.label).toMatch(/^Fetched at /);
    expect(described.label).not.toMatch(/Accurate as of/);
    expect(described.detail).toMatch(/did not report a quote time/i);
  });

  it('separates the quote time from the retrieval time for a cached quote', () => {
    const described = describePriceFreshness({
      quotedAt: QUOTED_AT,
      fetchedAt: QUOTED_AT,
      freshness: { kind: 'cached', ageMs: 4 * 60_000 },
    });

    expect(described.label).toMatch(/Accurate as of/);
    expect(described.detail).toMatch(/retrieved 4 minutes ago/);
    expect(described.tone).toBe('recent');
  });

  it('calls a cached copy of an old close the last recorded price, not a live quote', () => {
    // Friday's 15:28 IST close, cached seconds before a Sunday read.
    const described = describePriceFreshness({
      quotedAt: '2026-12-04T09:58:41.000Z',
      fetchedAt: '2026-12-06T13:57:24.931Z',
      freshness: { kind: 'cached', ageMs: 4883 },
    });
    expect(described.label).toMatch(/^Last recorded price, as of /);
    expect(described.label).not.toMatch(/Accurate as of/);
    expect(described.detail).toMatch(/most recent close rather than a live quote/);
  });

  /**
   * A close is not live just because it is recent. Each case is a quote the
   * provider answered while the market was shut. The first three fall inside
   * the old 20-hour cut-off, which called them live.
   */
  it.each([
    // Monday 15:29 IST close, read at 18:00 IST the same evening.
    ['a weekday evening', '2026-12-07T09:59:00.000Z', 2.5 * 60 * 60 * 1000],
    // Monday's close, read at 09:05 IST on Tuesday before the open.
    ['the next morning before the open', '2026-12-07T09:59:00.000Z', 17.6 * 60 * 60 * 1000],
    // Monday's close, read at 11:00 IST on Tuesday, a holiday with no trades.
    ['a weekday holiday', '2026-12-07T09:59:00.000Z', 19.5 * 60 * 60 * 1000],
    // Friday 15:28 IST close, read at 19:28 IST on Saturday.
    ['a Saturday', '2026-12-04T09:58:00.000Z', 28 * 60 * 60 * 1000 - 1],
  ])('calls a live read of the close on %s the last recorded price', (_when, quotedAt, ageMs) => {
    const live = describePriceFreshness({
      quotedAt,
      fetchedAt: new Date(Date.parse(quotedAt) + ageMs).toISOString(),
      freshness: { kind: 'live', ageMs },
    });
    expect(live.label).toMatch(/^Last recorded price, as of /);
    expect(live.detail).not.toMatch(/^Live quote/);
    expect(live.tone).not.toBe('live');

    // The same close cached a minute before that read.
    const cached = describePriceFreshness({
      quotedAt,
      fetchedAt: new Date(Date.parse(quotedAt) + ageMs - 60_000).toISOString(),
      freshness: { kind: 'cached', ageMs: 60_000 },
    });
    expect(cached.label).toMatch(/^Last recorded price, as of /);
    expect(cached.detail).not.toMatch(/^Live quote/);
  });

  it('still calls a quote from the session in progress live', () => {
    // Monday 14:50 IST, read at 14:52 IST.
    const described = describePriceFreshness({
      quotedAt: '2026-12-07T09:20:00.000Z',
      fetchedAt: '2026-12-07T09:22:00.000Z',
      freshness: { kind: 'live', ageMs: 120_000 },
    });
    expect(described.label).toMatch(/^Accurate as of /);
    expect(described.tone).toBe('live');
  });

  it('places the session between 09:15 and 15:30 IST on weekdays only', () => {
    const at = (iso: string) => Date.parse(iso);
    // Monday 7 Dec 2026. 09:15 IST is 03:45Z, 15:30 IST is 10:00Z.
    expect(isQuoteFromOpenSession(at('2026-12-07T03:45:00Z'), at('2026-12-07T03:46:00Z'))).toBe(true);
    expect(isQuoteFromOpenSession(at('2026-12-07T09:59:00Z'), at('2026-12-07T10:00:00Z'))).toBe(true);
    expect(isQuoteFromOpenSession(at('2026-12-07T09:59:00Z'), at('2026-12-07T10:00:01Z'))).toBe(false);
    // Read in session, but the quote is from before today's open.
    expect(isQuoteFromOpenSession(at('2026-12-07T03:40:00Z'), at('2026-12-07T03:50:00Z'))).toBe(false);
    // Sunday 6 Dec at 11:00 IST.
    expect(isQuoteFromOpenSession(at('2026-12-06T05:29:00Z'), at('2026-12-06T05:30:00Z'))).toBe(false);
    expect(isQuoteFromOpenSession(Number.NaN, at('2026-12-07T05:30:00Z'))).toBe(false);
  });

  it('never presents a scheduled close as a live price', () => {
    const described = describePriceFreshness({
      quotedAt: '2026-09-14T10:00:00.000Z',
      fetchedAt: '2026-09-14T10:30:00.000Z',
      freshness: { kind: 'daily-close', ageMs: 14 * 24 * 60 * 60 * 1000 },
    });

    expect(described.label).toMatch(/^Last close/);
    expect(described.label).not.toMatch(/Accurate as of/);
    expect(described.detail).toMatch(/not a live price/i);
    expect(described.tone).toBe('stale');
  });

  it('labels a price served while live pricing was failing', () => {
    const described = describePriceFreshness({
      quotedAt: QUOTED_AT,
      fetchedAt: QUOTED_AT,
      freshness: { kind: 'stale-cache', ageMs: 3 * 60 * 60 * 1000 },
    });

    expect(described.label).toMatch(/Last known price/);
    expect(described.detail).toMatch(/live pricing is unavailable/i);
    expect(described.tone).toBe('stale');
  });
});

describe('number formatting', () => {
  it('groups rupees the way an Indian reader expects', () => {
    expect(formatRupees(1197.6)).toMatch(/1,197\.60/);
  });

  it('always states the unit, so an amount is never read as a bare number', () => {
    expect(formatRupees(418)).toBe('₹418.00');
    expect(formatRupees(1197.6)).toBe('₹1,197.60');
    expect(formatRupees(-3.26)).toBe('−₹3.26');
  });

  it('shows an absent figure as a dash, never as zero', () => {
    for (const format of [formatRupees, formatPercent, formatMultiple, formatSignedPercent]) {
      expect(format(null), 'null').toBe('—');
      expect(format(undefined), 'undefined').toBe('—');
      expect(format(Number.NaN), 'NaN').toBe('—');
    }
  });

  it('keeps a genuine zero visible, and never hides a unit', () => {
    expect(formatPercent(0)).toBe('0.00%');
    expect(formatRupees(0)).toBe('₹0.00');
  });

  it('always carries the unit on a ratio, so a bare number is never ambiguous', () => {
    expect(formatPercent(18.5)).toBe('18.50%');
    expect(formatPercent(0.85)).toBe('0.85%');
    expect(formatPercent(-1.72)).toBe('−1.72%');
    expect(formatMultiple(41.3)).toBe('41.30x');
    expect(formatMultiple(41.3)).not.toContain('%');
  });

  it('signs a change explicitly', () => {
    expect(formatSignedPercent(2.5)).toBe('+2.50%');
    expect(formatSignedPercent(-2.5)).toBe('−2.50%');
    expect(formatSignedPercent(0)).toBe('0.00%');
  });

  it('renders durations in words', () => {
    expect(formatDuration(30_000)).toBe('moments');
    expect(formatDuration(5 * 60_000)).toBe('5 minutes');
    expect(formatDuration(60 * 60_000)).toBe('1 hour');
    expect(formatDuration(3 * 24 * 60 * 60 * 1000)).toBe('3 days');
  });
});
