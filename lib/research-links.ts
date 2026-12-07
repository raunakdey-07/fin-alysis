/**
 * Primary sources for a company.
 *
 * Fin-alysis summarises a handful of published figures and nothing else. These
 * are where the reader goes for the filings, notes and disclosures the screen
 * does not read.
 *
 * Server-safe on purpose: the news route offers the same links when no article
 * was retrieved, and the page offers them on every company.
 */
import { getSymbolEntry } from '@/lib/symbol-resolver';

export interface ResearchLink {
  label: string;
  href: string;
  source: string;
}

/**
 * NSE's company page, in the form NSE itself links to:
 * /get-quote/equity/ADANIPORTS/Adani-Ports-and-Special-Economic-Zone-Limited.
 * The name is the stock list's, which is NSE's own wording for the company.
 * The page carries the company's announcements, results and filings, so one
 * link replaces the two generic NSE search pages this list used to offer
 * under a company's name.
 */
export function nseCompanyPage(ticker: string, name: string | null): string {
  const slug = (name ?? ticker).trim().replace(/\s+/g, '-');
  return `https://www.nseindia.com/get-quote/equity/${encodeURIComponent(ticker)}/${encodeURIComponent(slug)}`;
}

/**
 * `basis` points the Screener.in link at the view the figures were read from,
 * so a reader who follows it sees the same numbers as the page.
 *
 * There is no BSE link. BSE addresses a company by its numeric scrip code
 * (/stock-share-price/itc-ltd/itc/500875/), which the stock list does not
 * carry, and the link built from the ticker alone never reached the company.
 */
export function buildResearchLinks(
  symbol: string,
  companyName: string | null,
  basis?: 'consolidated' | 'standalone'
): ResearchLink[] {
  const ticker = symbol.replace(/\.NS$/i, '').toUpperCase();
  const name = companyName ?? ticker;
  const listedName = getSymbolEntry(ticker)?.name ?? companyName;
  const screenerPage = `https://www.screener.in/company/${encodeURIComponent(ticker)}/`;

  return [
    {
      label: basis === 'consolidated' ? `${name}: company page (consolidated figures)` : `${name}: company page`,
      href: basis === 'consolidated' ? `${screenerPage}consolidated/` : screenerPage,
      source: 'Screener.in',
    },
    {
      label: `${ticker}: price and company profile`,
      href: `https://finance.yahoo.com/quote/${encodeURIComponent(ticker)}.NS`,
      source: 'Yahoo Finance',
    },
    {
      label: `${ticker}: quote, announcements and results`,
      href: nseCompanyPage(ticker, listedName),
      source: 'NSE India',
    },
  ];
}
