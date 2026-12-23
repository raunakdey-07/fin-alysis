/**
 * Primary sources for a company.
 *
 * Fin-alysis summarises a handful of published figures and nothing else. These
 * are where the reader goes for the filings, notes and disclosures the screen
 * does not read.
 *
 * Used on both sides: the news route offers the same links when no article was
 * retrieved, and the page offers them on every company. So it must not import
 * the stock list, which would send all of it to the browser (#113).
 */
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
 * `companyName` should be the stock list's name, which NSE's address uses.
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
  const screenerPage = `https://www.screener.in/company/${encodeURIComponent(ticker)}/`;

  return [
    {
      label: 'Full financials and annual reports',
      href: basis === 'consolidated' ? `${screenerPage}consolidated/` : screenerPage,
      source: 'Screener.in',
    },
    {
      label: 'Price history and company profile',
      href: `https://finance.yahoo.com/quote/${encodeURIComponent(ticker)}.NS`,
      source: 'Yahoo Finance',
    },
    {
      label: 'Announcements, results and filings',
      href: nseCompanyPage(ticker, companyName),
      source: 'NSE India',
    },
  ];
}

/**
 * Where to start researching when no company is in view: the home pages of the
 * same three sources, then the other exchange, the regulator and a free course.
 */
export const RESEARCH_HOMES: readonly ResearchLink[] = [
  { source: 'Screener.in', label: 'Company financials and stock screens', href: 'https://www.screener.in/' },
  { source: 'Yahoo Finance', label: 'Prices, charts and world markets', href: 'https://finance.yahoo.com/' },
  { source: 'NSE India', label: 'Quotes, company filings and index data', href: 'https://www.nseindia.com/' },
  { source: 'BSE India', label: 'Quotes, company filings and the Sensex', href: 'https://www.bseindia.com/' },
  { source: 'SEBI Investor', label: "The regulator's own guides for investors", href: 'https://investor.sebi.gov.in/' },
  { source: 'Zerodha Varsity', label: 'Free lessons on markets and investing', href: 'https://zerodha.com/varsity/' },
];
