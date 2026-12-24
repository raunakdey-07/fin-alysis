/**
 * "In the same industry" on a company's page: who is named, and in what order.
 *
 * The rule must hold when NSE's lists change, so most checks are about every
 * company. The named ones are pairs that would stay true for years.
 */
import { describe, expect, it } from 'vitest';
import nifty50 from '@/data/nifty50.json';
import nifty500 from '@/data/nifty500.json';
import stocks from '@/data/stocks.json';
import { FEWEST_PEERS, MOST_PEERS, peersOf } from '@/lib/peers';

const members = Object.values(nifty500.industries).flat();
const tickers = (symbol: string) => (peersOf(symbol)?.companies ?? []).map((company) => company.symbol.replace('.NS', ''));

describe('the Nifty 500 list', () => {
  it('is whole, names each company once, and holds the Nifty 50', () => {
    expect(members.length).toBeGreaterThan(480);
    expect(new Set(members).size).toBe(members.length);
    const missing = nifty50.symbols.filter((ticker) => !members.includes(ticker));
    // The two lists can be refreshed in different weeks.
    expect(missing.length).toBeLessThan(5);
  });
});

describe('peersOf', () => {
  it('names companies in the same business, the largest index first', () => {
    expect(peersOf('HDFCBANK.NS')?.scope).toBe('industry');
    expect(tickers('HDFCBANK.NS').slice(0, 3)).toEqual(['AXISBANK', 'ICICIBANK', 'KOTAKBANK']);
    expect(tickers('RELIANCE.NS')).toEqual(expect.arrayContaining(['BPCL', 'IOC']));
  });
  it('uses the rest of the sector when the business has fewer than two others', () => {
    expect(peersOf('ITC.NS')?.scope).toBe('sector');
    expect(tickers('ITC.NS').slice(0, 3)).toEqual(['HINDUNILVR', 'NESTLEIND', 'TATACONSUM']);
  });
  it('finds some for nearly every Nifty 50 company, and never the company itself', () => {
    expect(nifty50.symbols.filter((ticker) => tickers(ticker).length === 0).length).toBeLessThanOrEqual(3);
    for (const ticker of nifty50.symbols) expect(tickers(ticker)).not.toContain(ticker);
  });
  it('covers most of the stock list, and says nothing rather than name one', () => {
    const counts = stocks.map((entry) => peersOf(entry.symbol)?.companies.length ?? 0);
    expect(counts.filter((count) => count > 0).length / counts.length).toBeGreaterThan(0.8);
    expect(counts.filter((count) => count > 0 && (count < FEWEST_PEERS || count > MOST_PEERS))).toEqual([]);
    expect(peersOf('NOSUCHCOMPANY')).toBeNull();
  });
  it('writes names as a headline would', () => {
    expect(peersOf('ITC')?.companies[0]).toEqual({ symbol: 'HINDUNILVR.NS', name: 'Hindustan Unilever' });
  });
});
