/**
 * Screener.in is read once a day for a company, not once for every new server.
 * Next's cache is replaced by a map that behaves the same way: what the function
 * returns is stored, what it throws is not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCREENER_GROUP_CONSOLIDATED, SCREENER_GROUP_STANDALONE } from './fixtures/screener';

const store = vi.hoisted(() => new Map<string, string>());
vi.mock('next/cache', () => ({
  unstable_cache:
    (read: (slug: string) => Promise<unknown>, [version]: string[]) =>
    async (slug: string) => {
      const key = `${version}:${slug}`;
      if (!store.has(key)) store.set(key, JSON.stringify(await read(slug)));
      return JSON.parse(store.get(key)!);
    },
}));

const BASE = 'https://www.screener.in/company/RELIANCE/';
let consolidatedStatus = 200;
let calls: string[] = [];

/** A server that has just started: nothing in memory, the same shared cache. */
async function newServer() {
  vi.resetModules();
  return (await import('@/lib/fundamentals')).fetchFundamentals;
}

beforeEach(() => {
  store.clear();
  calls = [];
  consolidatedStatus = 200;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url));
    return String(url) === BASE
      ? new Response(SCREENER_GROUP_STANDALONE)
      : new Response(SCREENER_GROUP_CONSOLIDATED, { status: consolidatedStatus });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a reading shared by every server', () => {
  it('is not read again by a new server, and says it was stored', async () => {
    const first = await (await newServer())('RELIANCE');
    expect(calls).toHaveLength(2);
    expect(first.provenance).toMatchObject({ cacheHit: false, confidenceLevel: 'high' });

    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await (await newServer())('RELIANCE');
    expect(calls).toHaveLength(2);
    expect(second.fundamentals).toEqual(first.fundamentals);
    expect(second.provenance).toMatchObject({
      cacheHit: true,
      confidenceLevel: 'medium',
      lastUpdated: first.fundamentals!.fetchedAt,
    });
  });

  it("is not kept when the parent's figures stood in for the group's", async () => {
    consolidatedStatus = 503;
    const first = await (await newServer())('RELIANCE');
    expect(first.fundamentals?.basis).toBe('standalone');
    expect(first.provenance.warnings).toHaveLength(1);

    consolidatedStatus = 200;
    const second = await (await newServer())('RELIANCE');
    expect(second.fundamentals?.basis).toBe('consolidated');
  });

  it('is picked up within seconds once a stored reading is a day old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T10:00:00Z'));
    await (await newServer())('RELIANCE');

    vi.setSystemTime(new Date('2026-12-22T11:00:00Z'));
    const read = await newServer();
    expect((await read('RELIANCE')).fundamentals?.fetchedAt).toBe('2026-12-21T10:00:00.000Z');

    // Next has replaced the stored copy behind that answer.
    store.clear();
    await (await newServer())('RELIANCE');
    vi.setSystemTime(new Date('2026-12-22T11:00:11Z'));
    expect((await read('RELIANCE')).fundamentals?.fetchedAt).toBe('2026-12-22T11:00:00.000Z');
  });
});
