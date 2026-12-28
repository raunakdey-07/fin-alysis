/**
 * Names NSE does not list (#63).
 *
 * These use a small fixed list: the listed companies closest in spelling to each
 * name, and APPL Containers. On the real list they would fail whenever a company
 * with a similar name, or the company itself, joined NSE, and the weekly sync
 * would stop with them.
 */
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/nse/search/route';
import { resolveSymbol } from '@/lib/symbol-resolver';

vi.mock('@/data/stocks.json', async () => ({
  default: (await import('./fixtures/near-misses.json')).default,
}));

describe('names NSE does not list', () => {
  it.each([
    'google', 'nifty', 'sensex', 'qwerty', 'microsoft', 'tesla', 'amazon',
    'flipkart', 'phonepe', 'bitcoin', 'crude', 'rupee',
  ])('%s finds nothing rather than offering unrelated companies', (query) => {
    const result = resolveSymbol(query);
    expect(result.type).toBe('not-found');
    expect(result.suggestions ?? []).toEqual([]);
  });

  it.each(['apple', 'apple india'])('%s offers APPL Containers, one letter away, and does not open it', (query) => {
    const result = resolveSymbol(query);
    expect(result.type).toBe('suggestions');
    expect(result.suggestions?.map((entry) => entry.symbol)).toEqual(['APPLCONTNR.NS']);
  });

  it('tells the search box to ask, even with one company to offer', async () => {
    const url = 'https://fin-alysis.test/api/nse/search?q=apple';
    const body = await (await GET(new NextRequest(url))).json();
    expect(body.data).toHaveLength(1);
    expect(body.errorCode).toBe('MULTIPLE_MATCHES');
  });
});

describe('typing mistakes', () => {
  it('opens a well-known company', () => {
    expect(resolveSymbol('relianse')).toMatchObject({ type: 'confident', symbol: 'RELIANCE.NS' });
  });

  it('opens a small company by its real name', () => {
    expect(resolveSymbol('appl containers')).toMatchObject({ type: 'exact', symbol: 'APPLCONTNR.NS' });
  });
});
