/**
 * A source that fails must not take away what it said before: not from the page,
 * not from this server, and not from the copy the CDN hands to everyone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SCREENER_GROUP_CONSOLIDATED } from './fixtures/screener';

/** Next's shared cache: an old entry is answered at once and replaced behind. */
const store = vi.hoisted(() => new Map<string, { json: string; at: number }>());
const behind = vi.hoisted(() => ({ work: [] as Promise<unknown>[] }));
vi.mock('next/cache', () => ({
  unstable_cache:
    (read: (...args: unknown[]) => Promise<unknown>, [name]: string[], { revalidate }: { revalidate: number }) =>
    async (...args: unknown[]) => {
      const key = `${name}:${JSON.stringify(args)}`;
      const write = async () => {
        const json = JSON.stringify(await read(...args));
        store.set(key, { json, at: Date.now() });
        return JSON.parse(json);
      };
      const entry = store.get(key);
      if (!entry) return write();
      if (Date.now() - entry.at > revalidate * 1000) behind.work.push(write().catch(() => undefined));
      return JSON.parse(entry.json);
    },
}));
vi.mock('@/lib/sentiment/tone-model', () => ({ readHeadlines: async (list: unknown[]) => list.map(() => 1) }));

const START = Date.parse('2026-12-23T06:00:00Z');
const HOUR = 3_600_000;
const TOWNS = ['Kalinganagar', 'Netherlands', 'Jamshedpur', 'Ludhiana', 'Rotterdam', 'Odisha', 'Meramandali', 'Thailand'];
const feed = (word: string) =>
  `<rss><channel>${TOWNS.map(
    (town, i) =>
      `<item><title>Tata Steel shares react to ${town} ${word} - Paper ${i}</title><link>https://example.com/${word}/${i}</link><pubDate>${new Date(Date.now() - i * 345_600_000).toUTCString()}</pubDate><source url="https://example.com">Paper ${i}</source></item>`
  ).join('')}</channel></rss>`;

let google: () => Response;
let yahoo: () => Response;
let screener: () => Response;
let searches = 0;
const down = () => new Response('', { status: 500 });
const price = () =>
  new Response(
    JSON.stringify({
      chart: {
        result: [{ meta: { symbol: 'TATASTEEL.NS', currency: 'INR', regularMarketPrice: 160, regularMarketTime: Date.now() / 1000 } }],
      },
    })
  );

/** A server that has just started: nothing in memory, the same shared cache. */
async function newServer() {
  vi.resetModules();
  const [news, metrics] = await Promise.all([import('@/app/api/news/route'), import('@/app/api/metrics/route')]);
  const ask = async (get: (request: NextRequest) => Promise<Response>, path: string) => {
    const response = await get(new NextRequest(`https://fin-alysis.test/api/${path}?symbol=TATASTEEL`));
    return { status: response.status, cacheControl: response.headers.get('cache-control'), body: await response.json() };
  };
  return { news: () => ask(news.GET, 'news'), metrics: () => ask(metrics.GET, 'metrics') };
}

beforeEach(() => {
  store.clear();
  behind.work = [];
  searches = 0;
  google = () => new Response(feed('orders'));
  yahoo = price;
  screener = () => new Response(SCREENER_GROUP_CONSOLIDATED);
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('news.google')) {
      searches += 1;
      return google();
    }
    return url.includes('yahoo') ? yahoo() : screener();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('headlines', () => {
  it('are searched for once an hour, however many servers want them', async () => {
    const first = await (await newServer()).news();
    expect(first.status).toBe(200);
    vi.setSystemTime(START + HOUR - 1000);
    const second = await (await newServer()).news();
    expect(second.body.data.items).toEqual(first.body.data.items);
    expect(searches).toBe(1);
  });

  it('are answered at once when an hour old, and replaced seconds later', async () => {
    await (await newServer()).news();
    google = () => new Response(feed('results'));
    vi.setSystemTime(START + 2 * HOUR);
    const server = await newServer();
    const old = await server.news();
    expect(old.body.data.items[0].title).toMatch(/orders/);
    expect(old.body.data.beingReplaced).toBe(true);
    expect(old.cacheControl).toBe('no-store');

    await Promise.all(behind.work);
    vi.setSystemTime(START + 2 * HOUR + 3000);
    const fresh = await server.news();
    expect(fresh.body.data.items[0].title).toMatch(/results/);
    expect(fresh.body.data.beingReplaced).toBeUndefined();
    expect(searches).toBe(2);
  });

  it('are waited for when the stored ones are from an earlier part of the day', async () => {
    await (await newServer()).news();
    google = () => new Response(feed('results'));
    vi.setSystemTime(START + 7 * HOUR);
    expect((await (await newServer()).news()).body.data.items[0].title).toMatch(/results/);
    expect(searches).toBe(2);
  });

  it('stay, with the time they were read, when Google News does not answer', async () => {
    await (await newServer()).news();
    google = down;
    vi.setSystemTime(START + 7 * HOUR);
    const kept = await (await newServer()).news();
    expect(kept.status).toBe(200);
    expect(kept.body.data.items).toHaveLength(8);
    expect(kept.body.provenance.warnings).toEqual([
      'Headlines could not be refreshed. These were read on 23 Dec 2026, 11:30 IST.',
    ]);
  });

  it('that never came are an error, so the CDN keeps the ones it has', async () => {
    google = down;
    const none = await (await newServer()).news();
    expect(none).toMatchObject({ status: 503, cacheControl: 'no-store' });
    expect(none.body.data.state).toBe('unavailable');
    expect(none.body.data.items.length).toBeGreaterThan(0);
  });
});

describe('a company with one source down', () => {
  it('is answered with the other half, as an error', async () => {
    screener = down;
    const half = await (await newServer()).metrics();
    expect(half).toMatchObject({ status: 503, cacheControl: 'no-store' });
    expect(half.body).toMatchObject({ success: false, errorCode: 'PARTIAL_DATA' });
    expect(half.body.data.quote.price).toBe(160);
    expect(half.body.data.fundamentals).toBeNull();
  });

  it('is a whole answer when Screener.in simply has no page for it', async () => {
    screener = () => new Response('', { status: 404 });
    expect((await (await newServer()).metrics()).status).toBe(200);
  });

  it('is a whole answer when both are up', async () => {
    const whole = await (await newServer()).metrics();
    expect(whole.status).toBe(200);
    expect(whole.cacheControl).toContain('stale-if-error=86400');
  });
});

describe('the page', () => {
  it('keeps the figures and the price that a failing source gave before', async () => {
    const { keepFigures } = await import('@/components/home/fill-gaps');
    const whole = (await (await newServer()).metrics()).body.data;
    const none = { fundamentals: null, metrics: null, verdict: null, quote: null };
    vi.setSystemTime(START + 60_000);
    const filled = keepFigures({ ...whole, ...none }, whole);
    expect(filled.fundamentals).toEqual(whole.fundamentals);
    expect(filled.verdict).toEqual(whole.verdict);
    expect(filled.quote).toMatchObject({ price: 160, freshness: { kind: 'stale-cache', ageMs: 60_000 } });
    expect(keepFigures(whole, { ...whole, ...none })).toEqual(whole);
  });

  it('keeps the headlines on screen when the next answer has none', async () => {
    const { keepHeadlines } = await import('@/components/home/fill-gaps');
    const good = (await (await newServer()).news()).body.data;
    const none = { ...good, state: 'unavailable', items: [] };
    expect(keepHeadlines(none, good).items).toHaveLength(8);
    expect(keepHeadlines(good, none)).toEqual(good);
    expect(keepHeadlines({ ...good, state: 'empty', items: [] }, good).items).toEqual([]);
  });
});
