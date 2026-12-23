/**
 * The requests the document sends before the app's script arrives. They only
 * help when they are the very ones the page asks for next.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { companyUrls, EARLY_REQUESTS_SCRIPT, MARKET_URLS, takeEarlyRequest } from '@/components/home/early-requests';
import { symbolFromSearch } from '@/components/home/location';

/** Runs the script as a browser would, and returns what it asked for. */
function run(pathname: string, search: string): { fetched: string[]; marked: boolean } {
  const fetched: string[] = [];
  let marked = false;
  const fetchStub = (url: string) => {
    fetched.push(url);
    return Promise.reject(new Error('offline'));
  };
  const documentStub = { documentElement: { setAttribute: () => void (marked = true) } };
  new Function('window', 'location', 'document', 'fetch', EARLY_REQUESTS_SCRIPT)(
    {},
    { pathname, search },
    documentStub,
    fetchStub
  );
  return { fetched, marked };
}

describe('the early requests', () => {
  it.each([
    '',
    '?symbol=ITC.NS',
    '?symbol=itc',
    '?symbol=ITC.BO',
    '?symbol=ITC.NSE',
    '?symbol=%20tcs%20',
    '?symbol=M%26M.NS',
    '?symbol=BAJAJ-AUTO.NS',
    '?symbol=',
    '?symbol=%3Cscript%3E',
    '?symbol=A.B.C',
    '?symbol=ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    '?utm_source=x&symbol=INFY.NS',
  ])('are the ones the page will send for "%s"', (search) => {
    const symbol = symbolFromSearch(search);
    const urls = symbol ? companyUrls(symbol.replace(/\.NS$/, '')) : MARKET_URLS;
    // And the market's headline is hidden only when a company is coming.
    expect(run('/', search)).toEqual({ fetched: [urls.figures, urls.news], marked: symbol !== null });
  });

  it('are not sent from another page', () => {
    expect(run('/nowhere', '?symbol=ITC')).toEqual({ fetched: [], marked: false });
  });
});

describe('picking an early answer up', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('happens once, so a refresh asks again', () => {
    const answer = Promise.resolve(new Response('{}'));
    vi.stubGlobal('window', { __early: { '/api/market': answer } });
    expect(takeEarlyRequest('/api/market')).toBe(answer);
    expect(takeEarlyRequest('/api/market')).toBeNull();
    expect(takeEarlyRequest('/api/news')).toBeNull();
  });
});
