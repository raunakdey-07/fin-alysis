/**
 * The NSE and BSE links in "Go to the source" did not reach the company: the
 * two NSE links were NSE's generic search pages under a company's name, and the
 * BSE link left out the scrip code BSE addresses companies by.
 */
import { describe, expect, it } from 'vitest';
import { buildResearchLinks, nseCompanyPage } from '@/lib/research-links';
import { getSymbolEntry } from '@/lib/symbol-resolver';

const nseLinks = (symbol: string, name: string | null) =>
  buildResearchLinks(symbol, name).filter((link) => link.source === 'NSE India');

describe("NSE's company page", () => {
  it('opens the company, in the form NSE links to', () => {
    expect(nseCompanyPage('ADANIPORTS', 'Adani Ports and Special Economic Zone Limited')).toBe(
      'https://www.nseindia.com/get-quote/equity/ADANIPORTS/Adani-Ports-and-Special-Economic-Zone-Limited'
    );
  });

  it("uses the stock list's name, which is NSE's own", () => {
    const [nse] = nseLinks('RELIANCE.NS', getSymbolEntry('RELIANCE')!.name);
    expect(nse.href).toBe('https://www.nseindia.com/get-quote/equity/RELIANCE/Reliance-Industries-Limited');
  });

  it('escapes an ampersand in the ticker and the name', () => {
    expect(nseCompanyPage('M&M', 'Mahindra & Mahindra Limited')).toBe(
      'https://www.nseindia.com/get-quote/equity/M%26M/Mahindra-%26-Mahindra-Limited'
    );
  });

  it('falls back to the given name, then the ticker, for a company outside the list', () => {
    expect(nseCompanyPage('NOTLISTED', 'Some Company Limited')).toMatch(/\/NOTLISTED\/Some-Company-Limited$/);
    expect(nseCompanyPage('NOTLISTED', null)).toMatch(/\/NOTLISTED\/NOTLISTED$/);
  });

  it('is one link for the company, not two generic search pages', () => {
    const links = nseLinks('ITC', 'ITC Limited');
    expect(links).toHaveLength(1);
    expect(links[0].href).toContain('/get-quote/equity/ITC/');
    for (const link of buildResearchLinks('ITC', 'ITC Limited')) {
      expect(link.href).not.toMatch(/companies-listing\/(corporate-filings-announcements|quarterly-results)$/);
    }
  });
});

describe('BSE', () => {
  it('has no link that cannot reach the company', () => {
    for (const link of buildResearchLinks('ITC', 'ITC Limited')) {
      expect(link.href).not.toContain('bseindia.com');
    }
  });
});
