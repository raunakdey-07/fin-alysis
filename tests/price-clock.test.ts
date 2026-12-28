/**
 * A price is as current as the exchange is moving: re-read every minute while it
 * trades, on the server and on the page, and left alone when it does not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepCurrent } from '@/components/home/keep-current';
import cache from '@/lib/cache';
import { priceClock } from '@/lib/format';
import { fetchNSEQuote, quoteTtlMs } from '@/lib/nse';
import { forgetPauses } from '@/lib/utils/ask-provider';

const MINUTE = 60_000;
/** 23 Dec 2026 is a Wednesday. */
const ist = (time: string, day = '2026-12-23') => Date.parse(`${day}T${time}:00+05:30`);

describe('the clock', () => {
  it.each([
    ['00:00', '2026-12-23', false, 555],
    ['09:14', '2026-12-23', false, 1],
    ['09:15', '2026-12-23', true, 405],
    ['15:35', '2026-12-23', true, 25],
    ['16:00', '2026-12-23', false, 480],
    ['12:00', '2026-12-26', false, 720],
    ['12:00', '2026-12-27', false, 720],
  ])('at %s on %s: moving %s, for %i minutes more', (time, day, moving, minutes) => {
    expect(priceClock(ist(time, day))).toEqual({ moving, changesInMs: minutes * MINUTE });
  });
});

describe('how long the server keeps a price', () => {
  it.each([
    ['11:00', 1],
    ['15:35', 1],
    ['18:00', 30],
    ['09:05', 10],
  ])('at %s it is %i minutes', (time, minutes) => {
    expect(quoteTtlMs(ist(time))).toBe(minutes * MINUTE);
  });

  describe('for a company being watched', () => {
    let price = 304;
    beforeEach(() => {
      cache.clear();
      forgetPauses();
      vi.useFakeTimers({ toFake: ['Date'], now: ist('14:18') });
      vi.stubGlobal('fetch', async () => {
        const meta = { symbol: 'ITC.NS', currency: 'INR', regularMarketPrice: price, regularMarketTime: Date.now() / 1000 };
        return new Response(JSON.stringify({ chart: { result: [{ meta }] } }));
      });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('is a new price a minute later, not half an hour later', async () => {
      expect((await fetchNSEQuote('ITC')).price?.price).toBe(304);
      price = 305;
      vi.setSystemTime(ist('14:18') + 59_000);
      expect((await fetchNSEQuote('ITC')).price?.price).toBe(304);
      vi.setSystemTime(ist('14:19') + 1);
      expect((await fetchNSEQuote('ITC')).price?.price).toBe(305);
    });
  });
});

describe('the page', () => {
  let visibilityState = 'visible';
  let onVisible: () => void = () => undefined;
  let stop: () => void = () => undefined;
  const load = vi.fn();

  const open = (at: number, isMissingPart?: () => boolean) => {
    vi.useFakeTimers({ now: at });
    visibilityState = 'visible';
    load.mockClear();
    vi.stubGlobal('document', {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener: (_: string, listener: () => void) => (onVisible = listener),
      removeEventListener: () => (onVisible = () => undefined),
    });
    stop = keepCurrent(load, isMissingPart);
  };
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks at once, then every minute while prices move', () => {
    open(ist('11:00'));
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3 * MINUTE);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('asks every five minutes when they do not', () => {
    open(ist('20:00'));
    vi.advanceTimersByTime(10 * MINUTE);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('asks every minute at any hour while a part is missing, then slows down again', () => {
    let missing = true;
    open(ist('20:00'), () => missing);
    vi.advanceTimersByTime(3 * MINUTE);
    expect(load).toHaveBeenCalledTimes(4);
    missing = false;
    vi.advanceTimersByTime(4 * MINUTE);
    expect(load).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(MINUTE);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it('asks for nothing in a background tab, and at once when the reader is back', () => {
    open(ist('11:00'));
    visibilityState = 'hidden';
    vi.advanceTimersByTime(20 * MINUTE);
    expect(load).toHaveBeenCalledTimes(1);
    visibilityState = 'visible';
    onVisible();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('stops when the reader leaves', () => {
    open(ist('11:00'));
    stop();
    vi.advanceTimersByTime(5 * MINUTE);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
