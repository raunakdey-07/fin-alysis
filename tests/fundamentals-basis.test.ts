/**
 * Consolidated versus standalone figures (#29).
 *
 * For a group, screener.in's default page shows the listed parent alone.
 * Reliance standalone reads a P/E near 40 and an ROE under 8%; the group reads
 * a P/E of 22. These tests pin which view is used and that the page says so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cache from '@/lib/cache';
import { fetchFundamentals, linksToConsolidated, preferConsolidated } from '@/lib/fundamentals';
import { buildResearchLinks } from '@/lib/research-links';
import {
  SCREENER_GROUP_CONSOLIDATED,
  SCREENER_GROUP_STANDALONE,
  SCREENER_LOSSMAKING,
  SCREENER_PROFITABLE,
} from './fixtures/screener';
import type { StockFundamentals } from '@/types';

type Route = { status: number; body: string };

/** Stub fetch by URL. Anything not listed is a test failure. */
function stubScreener(routes: Record<string, Route>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      const route = routes[url];
      if (!route) throw new Error(`unexpected request: ${url}`);
      return new Response(route.body, { status: route.status });
    })
  );
  return calls;
}

const BASE = 'https://www.screener.in/company/RELIANCE/';

beforeEach(() => cache.clear());
afterEach(() => {
  cache.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('linksToConsolidated', () => {
  it('finds the "View Consolidated" link on a group standalone page', () => {
    expect(linksToConsolidated(SCREENER_GROUP_STANDALONE)).toBe(true);
  });

  it('is false on a page with no consolidated view, and on the consolidated page itself', () => {
    expect(linksToConsolidated(SCREENER_PROFITABLE)).toBe(false);
    expect(linksToConsolidated(SCREENER_LOSSMAKING)).toBe(false);
    expect(linksToConsolidated(SCREENER_GROUP_CONSOLIDATED)).toBe(false);
  });

  it('ignores a consolidated address whose link text says nothing about it', () => {
    expect(linksToConsolidated('<a href="/company/TCS/consolidated/">Tata Consultancy</a>')).toBe(false);
    expect(linksToConsolidated('<a href="/company/TCS/">View Consolidated</a>')).toBe(false);
  });
});

describe('preferConsolidated', () => {
  const reading = (periodEnd: string | null) => ({ periodEnd }) as StockFundamentals;

  it('keeps a consolidated reading of the same or a later year', () => {
    expect(preferConsolidated(reading('2026-03-31'), reading('2026-03-31'))).toBe(true);
    expect(preferConsolidated(reading('2025-03-31'), reading('2026-03-31'))).toBe(true);
    expect(preferConsolidated(reading(null), reading('2026-03-31'))).toBe(true);
  });

  it('drops a consolidated reading frozen in an older year', () => {
    expect(preferConsolidated(reading('2026-03-31'), reading('2024-03-31'))).toBe(false);
  });
});

describe('fetchFundamentals: which view is used', () => {
  it('uses the consolidated figures for a group, and says so', async () => {
    const calls = stubScreener({
      [BASE]: { status: 200, body: SCREENER_GROUP_STANDALONE },
      [`${BASE}consolidated/`]: { status: 200, body: SCREENER_GROUP_CONSOLIDATED },
    });

    const result = await fetchFundamentals('RELIANCE.NS');

    expect(calls).toEqual([BASE, `${BASE}consolidated/`]);
    expect(result.fundamentals?.basis).toBe('consolidated');
    expect(result.fundamentals?.peRatio).toBe(22);
    expect(result.fundamentals?.roce).toBe(10.3);
    expect(result.fundamentals?.eps).toBe(59.69);
    expect(result.provenance.source).toContain('consolidated figures');
    expect(result.provenance.warnings).toBeUndefined();
  });

  it('makes one request for a company with no consolidated view', async () => {
    const calls = stubScreener({ [BASE]: { status: 200, body: SCREENER_PROFITABLE } });

    const result = await fetchFundamentals('RELIANCE.NS');

    expect(calls).toEqual([BASE]);
    expect(result.fundamentals?.basis).toBe('standalone');
    expect(result.fundamentals?.peRatio).toBe(41.3);
    expect(result.provenance.source).toContain('standalone figures');
    expect(result.provenance.warnings).toBeUndefined();
  });

  it('keeps the standalone figures, with a warning, when the consolidated page fails', async () => {
    stubScreener({
      [BASE]: { status: 200, body: SCREENER_GROUP_STANDALONE },
      [`${BASE}consolidated/`]: { status: 500, body: 'error' },
    });

    const result = await fetchFundamentals('RELIANCE.NS');

    expect(result.fundamentals?.basis).toBe('standalone');
    expect(result.fundamentals?.peRatio).toBe(39.8);
    expect(result.provenance.warnings?.[0]).toMatch(/standalone figures for the listed company alone/);
  });

  it('keeps the standalone figures when the consolidated page has no figures', async () => {
    stubScreener({
      [BASE]: { status: 200, body: SCREENER_GROUP_STANDALONE },
      [`${BASE}consolidated/`]: { status: 200, body: '<html><body><h1>Reliance Industries Ltd</h1></body></html>' },
    });

    const result = await fetchFundamentals('RELIANCE.NS');

    expect(result.fundamentals?.basis).toBe('standalone');
    expect(result.provenance.warnings).toHaveLength(1);
  });

  it('gives the warning to every visitor, not only to the first', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2020-01-06T10:00:00Z'));
    const routes: Record<string, Route> = {
      [BASE]: { status: 200, body: SCREENER_GROUP_STANDALONE },
      [`${BASE}consolidated/`]: { status: 500, body: 'error' },
    };
    stubScreener(routes);
    const first = await fetchFundamentals('RELIANCE.NS');
    const second = await fetchFundamentals('RELIANCE.NS');
    expect(second.provenance.cacheHit).toBe(true);
    expect(second.provenance.warnings).toEqual(first.provenance.warnings);

    // Also when the figures stand in for an answer that does not come.
    routes[BASE] = { status: 500, body: 'error' };
    vi.setSystemTime(new Date('2020-01-06T17:00:00Z'));
    const later = await fetchFundamentals('RELIANCE.NS');
    expect(later.outage).toBe(true);
    expect(later.provenance.warnings).toHaveLength(2);
    expect(later.provenance.warnings?.[1]).toBe(first.provenance.warnings?.[0]);
  });

  it('says that the consolidated figures are older', async () => {
    stubScreener({
      [BASE]: { status: 200, body: SCREENER_GROUP_STANDALONE },
      [`${BASE}consolidated/`]: { status: 200, body: SCREENER_GROUP_CONSOLIDATED.replaceAll('2026-03-31', '2019-03-31') },
    });
    const result = await fetchFundamentals('RELIANCE.NS');
    expect(result.fundamentals?.basis).toBe('standalone');
    expect(result.provenance.warnings?.[0]).toMatch(/^The consolidated figures are from an earlier year/);
  });

  it('tries the consolidated page again after a few hours, not a month', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2020-01-06T10:00:00Z'));
    const routes: Record<string, Route> = {
      [BASE]: { status: 200, body: SCREENER_GROUP_STANDALONE },
      [`${BASE}consolidated/`]: { status: 503, body: 'busy' },
    };
    const calls = stubScreener(routes);

    expect((await fetchFundamentals('RELIANCE.NS')).fundamentals?.basis).toBe('standalone');
    // Within the retry window: served from cache, no new request.
    vi.setSystemTime(new Date('2020-01-06T15:00:00Z'));
    await fetchFundamentals('RELIANCE.NS');
    expect(calls).toHaveLength(2);

    // After it: read again, and this time the consolidated page answers.
    routes[`${BASE}consolidated/`] = { status: 200, body: SCREENER_GROUP_CONSOLIDATED };
    vi.setSystemTime(new Date('2020-01-06T17:00:00Z'));
    const again = await fetchFundamentals('RELIANCE.NS');
    expect(again.fundamentals?.basis).toBe('consolidated');
    expect(calls).toHaveLength(4);
  });

  it('does not keep a figures-less standalone page just because it links to a consolidated one', async () => {
    stubScreener({ [BASE]: { status: 404, body: 'not found' } });
    const result = await fetchFundamentals('RELIANCE.NS');
    expect(result.fundamentals).toBeNull();
  });
});

describe('buildResearchLinks: Screener link follows the figures', () => {
  it('points at the consolidated view when the figures came from it', () => {
    const [screener] = buildResearchLinks('RELIANCE', 'Reliance Industries Ltd', 'consolidated');
    expect(screener.href).toBe('https://www.screener.in/company/RELIANCE/consolidated/');
  });

  it('points at the default page otherwise', () => {
    for (const basis of ['standalone', undefined] as const) {
      const [screener] = buildResearchLinks('RELIANCE', 'Reliance Industries Ltd', basis);
      expect(screener.href).toBe('https://www.screener.in/company/RELIANCE/');
    }
  });
});
