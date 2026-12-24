/**
 * When a provider refuses, it is left alone for as long as it asks (#64).
 *
 * The replies are the real ones: Yahoo Finance and Google News refuse in plain
 * text or HTML, not in the format the app reads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cache from '@/lib/cache';
import { fetchFundamentals } from '@/lib/fundamentals';
import { fetchNSEQuote } from '@/lib/nse';
import { getNews } from '@/lib/sentiment';
import { askProvider, forgetPauses, pauseLeft } from '@/lib/utils/ask-provider';
import { SCREENER_GROUP_CONSOLIDATED } from './fixtures/screener';

const START = Date.parse('2026-12-23T06:00:00Z');
let calls: string[] = [];
let reply: (url: string) => Response;

const refusal = (status: number, retryAfter?: string) =>
  new Response('Too Many Requests\r\n', { status, headers: retryAfter ? { 'Retry-After': retryAfter } : {} });
const quote = (symbol: string) =>
  new Response(
    JSON.stringify({
      chart: { result: [{ meta: { symbol, currency: 'INR', regularMarketPrice: 100, regularMarketTime: START / 1000 } }] },
    })
  );

beforeEach(() => {
  cache.clear();
  forgetPauses();
  calls = [];
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    calls.push(String(input));
    return reply(String(input));
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Yahoo Finance refuses', () => {
  it('is asked once, not nine times, and the page says why there is no price', async () => {
    reply = () => refusal(429);
    const { price, provenance } = await fetchNSEQuote('ITC');
    expect(price).toBeNull();
    expect(provenance.warnings?.[0]).toMatch(/limiting requests/);
    expect(calls).toHaveLength(1);
  });

  it('is not asked for another company either, until the time it gave is over', async () => {
    reply = () => refusal(429, '30');
    await fetchNSEQuote('ITC');
    reply = () => quote('TCS.NS');
    vi.setSystemTime(START + 29_000);
    expect((await fetchNSEQuote('TCS')).price).toBeNull();
    expect(calls).toHaveLength(1);
    vi.setSystemTime(START + 30_001);
    expect((await fetchNSEQuote('TCS')).price?.price).toBe(100);
    expect(calls).toHaveLength(2);
  });

  it('does not add the circuit breaker to that wait', async () => {
    reply = () => refusal(429, '30');
    for (const symbol of ['ITC', 'TCS', 'INFY', 'LT', 'SBIN']) await fetchNSEQuote(symbol);
    reply = () => quote('ITC.NS');
    vi.setSystemTime(START + 30_001);
    expect((await fetchNSEQuote('ITC')).price?.price).toBe(100);
  });
});

describe('Yahoo Finance fails', () => {
  it('is tried three times for the NSE price, and never swapped for the BSE one', async () => {
    reply = (url) => (url.includes('.NS') ? new Response('<html>', { status: 502 }) : quote('ITC.BO'));
    expect((await fetchNSEQuote('ITC')).price).toBeNull();
    expect(calls).toHaveLength(3);
    expect(calls.every((url) => url.includes('ITC.NS'))).toBe(true);
  });

  it('still tries the BSE listing when it has no NSE one', async () => {
    reply = (url) => (url.includes('.NS') ? new Response('{}', { status: 404 }) : quote('ITC.BO'));
    expect((await fetchNSEQuote('ITC')).price?.price).toBe(100);
  });
});

describe('Screener.in refuses', () => {
  it('is left alone for a minute when it does not say for how long', async () => {
    reply = () => refusal(429);
    expect((await fetchFundamentals('ITC')).fundamentals).toBeNull();
    await fetchFundamentals('TCS');
    await fetchFundamentals('INFY');
    expect(calls).toHaveLength(1);

    reply = () => new Response(SCREENER_GROUP_CONSOLIDATED);
    vi.setSystemTime(START + 60_001);
    expect((await fetchFundamentals('TCS')).fundamentals).not.toBeNull();
  });

  it('does not stop the price', async () => {
    reply = (url) => (url.includes('screener.in') ? refusal(429) : quote('ITC.NS'));
    await fetchFundamentals('ITC');
    expect((await fetchNSEQuote('ITC')).price?.price).toBe(100);
  });
});

describe('Google News refuses', () => {
  // On the live site it refused one of two searches and answered the other.
  it('is left alone after two refusals in a row, not after one', async () => {
    reply = () => new Response('<html>Sorry</html>', { status: 503 });
    expect((await getNews({ symbol: 'TATASTEEL.NS', companyName: 'Tata Steel Limited' })).state).toBe('unavailable');
    expect(calls).toHaveLength(2);
    await getNews({ symbol: 'TCS.NS', companyName: 'Tata Consultancy Services Limited' });
    expect(calls).toHaveLength(2);
    expect(pauseLeft('google-news')).toBe(60_000);
  });
});

describe('the pause', () => {
  const ask = () => askProvider('screener', 'https://example.test/', {}, 1000);

  it.each([
    ['0', 5_000],
    ['45', 45_000],
    [undefined, 60_000],
    ['99999', 120_000],
  ])('for Retry-After %s is %i ms', async (header, expected) => {
    reply = () => refusal(429, header);
    await expect(ask()).rejects.toThrow('rate limiting');
    expect(pauseLeft('screener')).toBe(expected);
  });

  it('is only for refusals: another error leaves the provider open', async () => {
    reply = () => new Response('', { status: 500 });
    await ask();
    expect(pauseLeft('screener')).toBe(0);
  });
});
