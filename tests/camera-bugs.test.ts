/**
 * Three bugs seen on the live site on 6 Dec 2026.
 *
 * 1. Every company used the general market bands: Screener.in's pages no
 *    longer link a "Sector", so the sector came back null.
 * 2. The verdict read "the the general market bands".
 * 3. TCS's news counted a headline about Tecsys, which trades as TSX:TCS.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cache from '@/lib/cache';
import { extractSector, fetchFundamentals, withListedSector } from '@/lib/fundamentals';
import { calculateMetrics, describeVerdict, inferSectorProfile } from '@/lib/metrics';
import { matchesCompany, withoutForeignTickers } from '@/lib/sentiment';
import { SCREENER_LOSSMAKING, SCREENER_PROFITABLE } from './fixtures/screener';
import type { StockFundamentals } from '@/types';

/** A company page as Screener.in served it in December 2026: no "Sector" link. */
const PAGE_WITHOUT_SECTOR = SCREENER_LOSSMAKING.replace(/<a\b[^>]*title="(?:Broad Sector|Sector)"[^>]*>[\s\S]*?<\/a>/g, '');

function fundamentals(overrides: Partial<StockFundamentals> = {}): StockFundamentals {
  return {
    symbol: 'TCS',
    companyName: 'Tata Consultancy Services Ltd',
    peRatio: 24,
    pbRatio: 12,
    dividendYield: 2.1,
    eps: 134,
    bookValue: 260,
    faceValue: 1,
    sector: null,
    industry: 'Computers - Software & Consulting',
    roe: 51,
    roce: 64,
    periodEnd: '2026-03-31',
    fetchedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  };
}

describe('1. sector bands', () => {
  it('reads "Broad Industry" when the page links no sector', () => {
    expect(PAGE_WITHOUT_SECTOR).not.toMatch(/title="Sector"/);
    expect(extractSector(PAGE_WITHOUT_SECTOR)).toBe('Telecom - Services');
  });

  it('still prefers the "Sector" link when a page has one', () => {
    expect(extractSector(SCREENER_PROFITABLE)).toBe('Oil, Gas & Consumable Fuels');
  });

  it("puts the stock list's sector on TCS, ITC and Vodafone Idea", () => {
    expect(withListedSector(fundamentals()).sector).toBe('Information Technology');
    expect(withListedSector(fundamentals({ symbol: 'ITC' })).sector).toBe('FMCG & Consumer');
    expect(withListedSector(fundamentals({ symbol: 'IDEA.NS' })).sector).toBe('Telecom & Media');
  });

  it('keeps the page sector for a ticker the list does not cover', () => {
    const outside = fundamentals({ symbol: 'NOTLISTED', sector: 'IT - Software' });
    expect(withListedSector(outside)).toBe(outside);
  });

  it('scores TCS on the technology bands, not the general market ones', () => {
    const metrics = calculateMetrics(withListedSector(fundamentals()));
    expect(metrics.sectorProfile.key).toBe('technology');
    expect(inferSectorProfile(withListedSector(fundamentals({ symbol: 'ITC' })).sector).profile.key).toBe('consumer');
  });

  describe('through fetchFundamentals', () => {
    beforeEach(() => cache.clear());
    afterEach(() => {
      cache.clear();
      vi.unstubAllGlobals();
    });

    it('returns the listed sector for a page without one, fresh and from cache', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(PAGE_WITHOUT_SECTOR, { status: 200 })));
      const fresh = await fetchFundamentals('ITC.NS');
      expect(fresh.fundamentals?.sector).toBe('FMCG & Consumer');
      const cached = await fetchFundamentals('ITC.NS');
      expect(cached.provenance.cacheHit).toBe(true);
      expect(cached.fundamentals?.sector).toBe('FMCG & Consumer');
    });
  });
});

describe('2. band label', () => {
  it('never writes "the the"', () => {
    const general = calculateMetrics(fundamentals({ symbol: 'NOTLISTED', sector: null }));
    expect(general.sectorProfile.key).toBe('general');
    const text = [
      describeVerdict(general).basis ?? '',
      ...general.valuation.highlights,
      ...general.businessQuality.highlights,
    ].join(' ');
    expect(text).not.toMatch(/\bthe the\b/i);
    expect(general.valuation.highlights.join(' ')).toMatch(/the general market (band|range|fair band)/);
  });
});

describe('3. foreign tickers in headlines', () => {
  const tcs = {
    symbol: 'TCS.NS',
    companyName: 'Tata Consultancy Services Limited',
    aliases: ['tcs', 'tata consultancy services limited', 'tata consultancy services'],
  };

  it('does not read a Tecsys headline as TCS news', () => {
    expect(matchesCompany('Tecsys Inc. (TSX:TCS) shares rise after quarterly results', tcs)).toBe(false);
    expect(matchesCompany('Tecsys (TSX: TCS) stock hits 52-week high', tcs)).toBe(false);
    expect(matchesCompany('TCS.TO shares jump on new supply-chain contract', tcs)).toBe(false);
  });

  it('still reads TCS news, including NSE-tagged tickers and headlines that mention both', () => {
    expect(matchesCompany('TCS shares fall 2% after Q2 results', tcs)).toBe(true);
    expect(matchesCompany('Tata Consultancy Services (NSE: TCS) stock slips', tcs)).toBe(true);
    expect(matchesCompany('TCS shares rise; Tecsys (TSX:TCS) also gains', tcs)).toBe(true);
  });

  it('only removes tickers written with a foreign exchange', () => {
    expect(withoutForeignTickers('Tecsys (TSX:TCS) and Shopify (NYSE: SHOP) rise')).not.toMatch(/TCS|SHOP/);
    expect(withoutForeignTickers('TCS (NSE: TCS) and ITC (BSE: 500875)')).toBe('TCS (NSE: TCS) and ITC (BSE: 500875)');
  });
});
