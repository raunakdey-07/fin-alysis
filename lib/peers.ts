import nifty50 from '@/data/nifty50.json';
import nifty500 from '@/data/nifty500.json';
import { shortName } from '@/lib/market';
import { getSymbolEntry } from '@/lib/symbol-resolver';
import type { Peers } from '@/types';

/** The most shown. Fewer than two is not a comparison, so then none are. */
export const MOST_PEERS = 4;
export const FEWEST_PEERS = 2;

const FIRST_50 = new Set(nifty50.symbols);
const NEXT_50 = new Set(nifty500.next50);
/** Size, as far as NSE's lists tell it: the top 50, the next 50, then the rest of the 500. */
const rank = (ticker: string) => (FIRST_50.has(ticker) ? 0 : NEXT_50.has(ticker) ? 1 : 2);
const byRank = (a: string, b: string) => rank(a) - rank(b) || a.localeCompare(b);

/** A company's line of business: "Refineries & Marketing", in the stock list. */
const business = (ticker: string) => getSymbolEntry(ticker)?.industry?.trim().toLowerCase() || null;

/** NSE's industry for each company of the Nifty 500, and who does the same business. */
const sectorOf = new Map<string, string>();
const inBusiness = new Map<string, string[]>();
for (const [sector, tickers] of Object.entries(nifty500.industries)) {
  for (const ticker of tickers) {
    const line = business(ticker);
    if (!line) continue;
    sectorOf.set(ticker, sector);
    inBusiness.set(line, [...(inBusiness.get(line) ?? []), ticker]);
  }
}

/**
 * Companies to look at beside this one.
 *
 * Those of the Nifty 500 in the same line of business come first, which is what
 * makes a bank's neighbours banks and not insurers. Only when there are fewer
 * than two are the large companies of its sector added, so ITC gets Nestle
 * beside Hindustan Unilever. Within each, the Nifty 50 leads, then the next 50.
 * IndiGo has none: no other airline is in the 500, and a forced row is worse.
 */
export function peersOf(symbol: string): Peers | null {
  const ticker = symbol.replace(/\.NS$/i, '').toUpperCase();
  const line = business(ticker);
  const close = (line ? (inBusiness.get(line) ?? []) : []).filter((other) => other !== ticker).sort(byRank);

  let found = close;
  if (close.length < FEWEST_PEERS) {
    // A company outside the 500 belongs where the 500's own companies in its business do.
    const sector = sectorOf.get(ticker) ?? sectorOf.get(close[0] ?? '');
    const large = [...sectorOf]
      .filter(([other, its]) => its === sector && rank(other) < 2 && other !== ticker && !close.includes(other))
      .map(([other]) => other)
      .sort(byRank);
    found = [...close, ...large];
  }
  if (found.length < FEWEST_PEERS) return null;

  return {
    scope: close.length < FEWEST_PEERS ? 'sector' : 'industry',
    companies: found.slice(0, MOST_PEERS).map((other) => ({ symbol: `${other}.NS`, name: shortName(other) })),
  };
}
