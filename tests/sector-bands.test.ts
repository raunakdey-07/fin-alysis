/**
 * Sector bands (#26).
 *
 * Telecom was scored on technology bands, exchanges and depositories on bank
 * bands, and chemicals, textiles and real estate on the general ones. The
 * stock list also filed whole industries under the wrong sector: developers
 * under Infrastructure, broadcasters and exchanges under IT, cinemas and
 * edible-oil makers under Energy, shipbuilders under Banking.
 */
import { describe, expect, it } from 'vitest';
import stocks from '@/data/stocks.json';
import { withListedSector } from '@/lib/fundamentals';
import { calculateMetrics, describeVerdict, inferSectorProfile } from '@/lib/metrics';
import { industrySectorTable } from '../scripts/sync-nse-symbols.mjs';
import type { StockFundamentals } from '@/types';

function reading(symbol: string, overrides: Partial<StockFundamentals> = {}): StockFundamentals {
  return {
    symbol,
    companyName: symbol,
    peRatio: 30,
    pbRatio: 5,
    dividendYield: 1,
    eps: 10,
    bookValue: 60,
    faceValue: 1,
    sector: null,
    industry: null,
    roe: 15,
    roce: 14,
    periodEnd: '2026-03-31',
    fetchedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  };
}

const bandsFor = (symbol: string, overrides: Partial<StockFundamentals> = {}) =>
  calculateMetrics(withListedSector(reading(symbol, overrides))).sectorProfile;

describe("NSE's 22 sector names", () => {
  it.each([
    ['Automobile and Auto Components', 'capital'],
    ['Capital Goods', 'capital'],
    ['Chemicals', 'chemicals'],
    ['Construction', 'capital'],
    ['Construction Materials', 'capital'],
    ['Consumer Durables', 'consumer'],
    ['Consumer Services', 'consumer'],
    ['Diversified', 'general'],
    ['Fast Moving Consumer Goods', 'consumer'],
    ['Financial Services', 'banking'],
    ['Forest Materials', 'general'],
    ['Healthcare', 'pharma'],
    ['Information Technology', 'technology'],
    ['Media Entertainment & Publication', 'media'],
    ['Metals & Mining', 'metals'],
    ['Oil Gas & Consumable Fuels', 'energy'],
    ['Power', 'energy'],
    ['Realty', 'realty'],
    ['Services', 'general'],
    ['Telecommunication', 'telecom'],
    ['Textiles', 'textiles'],
    ['Utilities', 'energy'],
  ])('%s uses the %s bands', (sector, key) => {
    const { profile, recognised } = inferSectorProfile(sector);
    expect(profile.key).toBe(key);
    expect(recognised).toBe(key !== 'general');
  });
});

describe("the stock list's sectors", () => {
  it.each([
    ['Banking & Financial Services', 'banking'],
    ['Information Technology', 'technology'],
    ['FMCG & Consumer', 'consumer'],
    ['Pharma & Healthcare', 'pharma'],
    ['Infrastructure & Industrials', 'capital'],
    ['Auto & Mobility', 'capital'],
    ['Energy & Utilities', 'energy'],
    ['Metals & Mining', 'metals'],
    ['Chemicals', 'chemicals'],
    ['Real Estate', 'realty'],
    ['Telecom & Media', 'telecom'],
    ['Textiles & Apparel', 'textiles'],
    ['Agriculture', 'general'],
    ['Other', 'general'],
  ])('%s uses the %s bands', (sector, key) => {
    expect(inferSectorProfile(sector).profile.key).toBe(key);
  });

  it('names a band for every sector the list uses', () => {
    const used = new Set((stocks as { sector: string }[]).map((entry) => entry.sector));
    const unbanded = [...used].filter(
      (sector) => !['Agriculture', 'Other'].includes(sector) && !inferSectorProfile(sector).recognised
    );
    expect(unbanded).toEqual([]);
  });
});

describe('industry decides where the sector is too coarse', () => {
  it.each([
    ['Exchange and Data Platform', 'Information Technology', 'capitalMarkets'],
    ['Depositories Clearing Houses and Other Intermediaries', 'Banking & Financial Services', 'capitalMarkets'],
    ['Asset Management Company', 'Banking & Financial Services', 'capitalMarkets'],
    ['Stockbroking & Allied', 'Banking & Financial Services', 'capitalMarkets'],
    ['Ratings', 'Banking & Financial Services', 'capitalMarkets'],
    ['Private Sector Bank', 'Banking & Financial Services', 'banking'],
    ['Non Banking Financial Company (NBFC)', 'Banking & Financial Services', 'banking'],
    ['Telecom - Cellular & Fixed line services', 'Telecom & Media', 'telecom'],
    ['Telecom - Infrastructure', 'Infrastructure & Industrials', 'telecom'],
    ['TV Broadcasting & Software Production', 'Information Technology', 'media'],
    ['Film Production Distribution & Exhibition', 'Energy & Utilities', 'media'],
    ['Print Media', 'Telecom & Media', 'media'],
    ['E-Learning', 'Telecom & Media', 'media'],
    ['Residential Commercial Projects', 'Infrastructure & Industrials', 'realty'],
    ['Cement & Cement Products', 'Infrastructure & Industrials', 'capital'],
    ['Printing Inks', 'Chemicals', 'chemicals'],
  ])('%s (filed under %s) uses the %s bands', (industry, sector, key) => {
    expect(inferSectorProfile(sector, industry).profile.key).toBe(key);
  });

  it('reads a capital-markets sector as capital markets, not banking', () => {
    expect(inferSectorProfile('Capital Markets').profile.key).toBe('capitalMarkets');
  });
});

describe('real companies, through the stock list', () => {
  it.each([
    ['IDEA', 'telecom'],
    ['BHARTIARTL', 'telecom'],
    ['INDUSTOWER', 'telecom'],
    ['ZEEL', 'media'],
    ['SUNTV', 'media'],
    ['PVRINOX', 'media'],
    ['SAREGAMA', 'media'],
    ['BSE', 'capitalMarkets'],
    ['MCX', 'capitalMarkets'],
    ['CDSL', 'capitalMarkets'],
    ['HDFCAMC', 'capitalMarkets'],
    ['ANGELONE', 'capitalMarkets'],
    ['HDFCBANK', 'banking'],
    ['DLF', 'realty'],
    ['GODREJPROP', 'realty'],
    ['MAZDOCK', 'capital'],
    ['COCHINSHIP', 'capital'],
    ['PIDILITIND', 'chemicals'],
    ['UPL', 'chemicals'],
    ['KPRMILL', 'textiles'],
    ['PATANJALI', 'consumer'],
    ['TITAN', 'consumer'],
    ['TCS', 'technology'],
    ['ULTRACEMCO', 'capital'],
  ])('%s uses the %s bands', (symbol, key) => {
    expect(bandsFor(symbol).key).toBe(key);
  });

  it("prefers Screener.in's industry when the page gives one", () => {
    // A company the list files as telecom, whose page names a broadcaster.
    expect(bandsFor('IDEA', { industry: 'TV Broadcasting & Software Production' }).key).toBe('media');
  });

  it('tells Vodafone Idea it was read on telecom bands, not technology ones', () => {
    const verdict = describeVerdict(calculateMetrics(withListedSector(reading('IDEA'))));
    expect(verdict.basis).toContain('using Telecom bands');
    expect(verdict.basis).not.toMatch(/Technology/);
  });
});

describe('the refiled stock list', () => {
  const entries = stocks as { symbol: string; sector: string; industry: string }[];

  /** How the weekly sync files a new listing in each of these industries. */
  it.each([
    ['Residential Commercial Projects', 'Real Estate'],
    ['Residential, Commercial Projects', 'Real Estate'],
    ['TV Broadcasting & Software Production', 'Telecom & Media'],
    ['Film Production Distribution & Exhibition', 'Telecom & Media'],
    ['Digital Entertainment', 'Telecom & Media'],
    ['Telecom - Infrastructure', 'Telecom & Media'],
    ['Exchange and Data Platform', 'Banking & Financial Services'],
    ['Depositories Clearing Houses and Other Intermediaries', 'Banking & Financial Services'],
    ['Financial Technology (Fintech)', 'Banking & Financial Services'],
    ['Edible Oil', 'FMCG & Consumer'],
    ['Ship Building & Allied Services', 'Infrastructure & Industrials'],
    ['Gems, Jewellery And Watches', 'FMCG & Consumer'],
  ])('files %s under %s, for every company and for new listings', (industry, sector) => {
    const filed = new Set(entries.filter((entry) => entry.industry === industry).map((entry) => entry.sector));
    expect([...filed]).toEqual([sector]);
    expect(industrySectorTable(entries).get(industry)).toBe(sector);
  });
});

describe('every profile', () => {
  const sectors = [
    'Banking & Financial Services', 'Information Technology', 'FMCG & Consumer', 'Pharma & Healthcare',
    'Infrastructure & Industrials', 'Energy & Utilities', 'Metals & Mining', 'Chemicals', 'Real Estate',
    'Telecom & Media', 'Textiles & Apparel', 'Capital Markets', 'Media', 'Other',
  ];

  it.each(sectors)('%s has bands in order', (sector) => {
    const p = inferSectorProfile(sector).profile;
    expect(p.peLow).toBeLessThan(p.peFair);
    expect(p.peFair).toBeLessThan(p.peHigh);
    expect(p.pbLow).toBeLessThan(p.pbFair);
    expect(p.pbFair).toBeLessThan(p.pbHigh);
    expect(p.roeWeak).toBeLessThan(p.roeHealthy);
    expect(p.roeHealthy).toBeLessThan(p.roeStrong);
    expect(p.roceWeak).toBeLessThan(p.roceStrong);
    expect(p.label).not.toMatch(/^the /i);
  });
});
