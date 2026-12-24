/** The search box, asked the way people ask Google. */
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/nse/search/route';

async function search(q: string, sector?: string) {
  const url = new URL('https://fin-alysis.test/api/nse/search');
  url.searchParams.set('q', q);
  if (sector) url.searchParams.set('sector', sector);
  const body = await (await GET(new NextRequest(url))).json();
  return {
    found: (body.data as { displaySymbol: string }[]).map((entry) => entry.displaySymbol),
    /** Pressing Enter opens the first, unless the reader has to choose. */
    choose: body.errorCode === 'MULTIPLE_MATCHES',
    says: body.error as string | undefined,
  };
}

describe('market words around a name', () => {
  it.each([
    ['ITC share price', 'ITC'],
    ['itc share', 'ITC'],
    ['hdfc bank share price today', 'HDFCBANK'],
    ['tcs stock', 'TCS'],
    ['tata steel share price nse', 'TATASTEEL'],
    ['bse share price', 'BSE'],
    ['reliance results', 'RELIANCE'],
  ])('%s opens %s', async (query, symbol) => {
    const { found, choose } = await search(query);
    expect(found[0]).toBe(symbol);
    expect(choose).toBe(false);
  });
  it('stay when they are the name, or all there is', async () => {
    expect((await search('Anand Rathi Share and Stock Brokers')).found[0]).toBe('ARSSBL');
    expect((await search('stock')).found).not.toEqual([]);
  });
});

describe('a name several companies share', () => {
  it('opens the one most people mean, and lists the others', async () => {
    const hdfc = await search('hdfc');
    expect(hdfc.choose).toBe(false);
    expect(hdfc.found[0]).toBe('HDFCBANK');
    expect(hdfc.found).toEqual(expect.arrayContaining(['HDFCLIFE', 'HDFCAMC']));
    expect((await search('sbi')).found).toEqual(expect.arrayContaining(['SBIN', 'SBILIFE', 'SBICARD']));
    expect((await search('itc')).found).toEqual(['ITC', 'ITCHOTELS']);
  });
  it('puts Nifty 50 companies first when it cannot tell', async () => {
    const { found, choose } = await search('tata');
    expect(choose).toBe(true);
    expect(found.slice(0, 4).sort()).toEqual(['TATACONSUM', 'TATASTEEL', 'TCS', 'TMPV']);
    expect(found).toHaveLength(8);
    expect((await search('adani')).found.slice(0, 2).sort()).toEqual(['ADANIENT', 'ADANIPORTS']);
  });
  it('keeps to the sector that was picked', async () => {
    const { found } = await search('hdfc', 'Banking & Financial Services');
    expect(found).toContain('HDFCLIFE');
    expect((await search('tata', 'Metals & Mining')).found).not.toContain('TCS');
  });
});

describe('an index', () => {
  it.each(['nifty', 'Nifty 50', 'sensex', 'bank nifty'])('"%s" points to the market page', async (query) => {
    const { found, says } = await search(query);
    expect(found).toEqual([]);
    expect(says).toMatch(/Market page/);
  });
});
