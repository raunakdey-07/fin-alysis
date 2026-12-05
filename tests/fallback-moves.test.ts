/**
 * Fallback prices and the moves they carry (#22).
 *
 * When the live quote fails, the price can come from the stale cache or the
 * end-of-day snapshot. Its session move and recent move describe the session
 * it was recorded in. Once a newer session has opened, scoring them as
 * "Today's move" misreports an earlier day as today.
 *
 * Times below are written in IST (+05:30). 4 Dec 2026 is a Friday.
 */
import { describe, expect, it } from 'vitest';
import { calculateSignalsScore, movesAreCurrent, sessionOpenedBetween } from '@/lib/metrics';
import type { StockPrice } from '@/types';

const ist = (local: string) => Date.parse(`${local}+05:30`);

function price(overrides: Partial<StockPrice> = {}): StockPrice {
  return {
    symbol: 'TEST',
    price: 95,
    change: 3,
    changePercent: 3,
    recentChangePercent: 6,
    volume: 1000,
    previousClose: 92,
    dayOpen: 92,
    dayHigh: 96,
    dayLow: 91,
    fiftyTwoWeekHigh: 200,
    fiftyTwoWeekLow: 50,
    quotedAt: '2026-12-04T15:29:59+05:30',
    fetchedAt: '2026-12-04T16:15:00+05:30',
    exchangeTimezone: 'Asia/Kolkata',
    freshness: { kind: 'daily-close', ageMs: 0 },
    ...overrides,
  };
}

describe('sessionOpenedBetween', () => {
  it('sees no session over a weekend', () => {
    expect(sessionOpenedBetween(ist('2026-12-04T16:15:00'), ist('2026-12-06T22:00:00'))).toBe(false);
  });

  it('sees Monday open at 09:15 IST, not a minute before', () => {
    const fridayEvening = ist('2026-12-04T16:15:00');
    expect(sessionOpenedBetween(fridayEvening, ist('2026-12-07T09:14:00'))).toBe(false);
    expect(sessionOpenedBetween(fridayEvening, ist('2026-12-07T09:15:00'))).toBe(true);
  });

  it('sees no new session later on the same day', () => {
    expect(sessionOpenedBetween(ist('2026-12-07T15:40:00'), ist('2026-12-07T23:59:00'))).toBe(false);
  });

  it('sees the open when the price was taken before it the same morning', () => {
    expect(sessionOpenedBetween(ist('2026-12-07T09:00:00'), ist('2026-12-07T09:30:00'))).toBe(true);
  });

  it('sees a session in any span longer than a long weekend', () => {
    expect(sessionOpenedBetween(ist('2026-11-01T10:00:00'), ist('2026-12-04T10:00:00'))).toBe(true);
  });

  it('is false for a span that is empty, backwards or unknown', () => {
    const t = ist('2026-12-07T10:00:00');
    expect(sessionOpenedBetween(t, t)).toBe(false);
    expect(sessionOpenedBetween(t, t - 1000)).toBe(false);
    expect(sessionOpenedBetween(Number.NaN, t)).toBe(false);
  });
});

describe('movesAreCurrent', () => {
  it('trusts a live quote, even one that is the last close', () => {
    const live = price({ freshness: { kind: 'live', ageMs: 3 * 86_400_000 } });
    expect(movesAreCurrent(live, ist('2026-12-08T11:00:00'))).toBe(true);
  });

  it("keeps an end-of-day snapshot's moves until the next session opens", () => {
    expect(movesAreCurrent(price(), ist('2026-12-04T21:00:00'))).toBe(true);
    expect(movesAreCurrent(price(), ist('2026-12-06T12:00:00'))).toBe(true);
    expect(movesAreCurrent(price(), ist('2026-12-07T10:00:00'))).toBe(false);
  });

  it('drops the moves of a stale-cache price fetched before this morning\'s open', () => {
    const stale = price({
      quotedAt: '2026-12-04T15:29:59+05:30',
      fetchedAt: '2026-12-07T09:05:00+05:30',
      freshness: { kind: 'stale-cache', ageMs: 0 },
    });
    expect(movesAreCurrent(stale, ist('2026-12-07T09:10:00'))).toBe(true);
    expect(movesAreCurrent(stale, ist('2026-12-07T09:20:00'))).toBe(false);
  });

  it('keeps a cached quote fetched during the same session', () => {
    const cached = price({
      quotedAt: '2026-12-07T10:00:00+05:30',
      fetchedAt: '2026-12-07T10:00:05+05:30',
      freshness: { kind: 'cached', ageMs: 0 },
    });
    expect(movesAreCurrent(cached, ist('2026-12-07T10:25:00'))).toBe(true);
  });

  it('distrusts a fallback whose times cannot be read', () => {
    const unknown = price({ quotedAt: null, fetchedAt: 'not a date' });
    expect(movesAreCurrent(unknown, ist('2026-12-07T10:00:00'))).toBe(false);
  });

  it('has nothing to drop without a price', () => {
    expect(movesAreCurrent(null, ist('2026-12-07T10:00:00'))).toBe(true);
  });
});

describe('calculateSignalsScore with a fallback price', () => {
  it("scores a snapshot's moves on the evening they were recorded", () => {
    const reading = calculateSignalsScore(price(), 'neutral', true, ist('2026-12-04T21:00:00'));
    expect(reading.available).toBe(4);
  });

  it("leaves an earlier session's moves out once a newer session has opened", () => {
    const fresh = calculateSignalsScore(price(), 'neutral', true, ist('2026-12-04T21:00:00'));
    const stale = calculateSignalsScore(price(), 'neutral', true, ist('2026-12-07T10:00:00'));

    expect(stale.available).toBe(2);
    expect(stale.coverage).toBe(0.5);
    // A +3% session and +6% week pushed the reading up; without them it is the
    // range and the tone alone.
    expect(stale.score).toBeLessThan(fresh.score!);
    // Said once for both inputs, and only as a pointer: the card's own note
    // gives the reason and the date.
    const pointer = "Today's move and recent movement are not used; the note in this card says why.";
    expect(stale.notes.filter((note) => note === pointer)).toHaveLength(1);
    expect(stale.notes.some((note) => /was not available/.test(note))).toBe(false);
  });

  it('never drops the moves of a live quote', () => {
    const live = price({ freshness: { kind: 'live', ageMs: 5000 } });
    expect(calculateSignalsScore(live, 'neutral', true, ist('2026-12-09T10:00:00')).available).toBe(4);
  });
});
