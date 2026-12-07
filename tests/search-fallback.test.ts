/**
 * #63: search offered unrelated companies for anything outside the list, and
 * renamed tickers resolved wrongly.
 */
import { describe, expect, it } from 'vitest';
import { extractSymbol, resolveSymbol } from '@/lib/symbol-resolver';

const symbolsOf = (query: string) => {
  const result = resolveSymbol(query);
  return result.type === 'suggestions'
    ? (result.suggestions ?? []).map((entry) => entry.symbol)
    : result.symbol
      ? [result.symbol]
      : [];
};

describe('queries outside the list', () => {
  it.each([
    'apple', 'google', 'nifty', 'sensex', 'qwerty', 'microsoft', 'tesla', 'amazon',
    'flipkart', 'phonepe', 'bitcoin', 'crude', 'rupee', 'apple india',
  ])('%s finds nothing rather than offering unrelated companies', (query) => {
    const result = resolveSymbol(query);
    expect(result.type).toBe('not-found');
    expect(result.suggestions ?? []).toEqual([]);
  });
});

describe('former names and tickers', () => {
  it('finds Zomato under its new name, Eternal', () => {
    expect(resolveSymbol('zomato')).toMatchObject({ type: 'exact', symbol: 'ETERNAL.NS' });
    expect(symbolsOf('zomto')).toEqual(['ETERNAL.NS']);
  });

  it.each(['tatamotors', 'TATAMOTORS', 'tata motors'])(
    '%s offers both companies the old Tata Motors became',
    (query) => {
      const result = resolveSymbol(query);
      expect(result.type).toBe('suggestions');
      expect(symbolsOf(query).sort()).toEqual(['TMCV.NS', 'TMPV.NS']);
    }
  );

  it('still opens Tata Motors Limited by its full name', () => {
    expect(resolveSymbol('tata motors limited')).toMatchObject({ type: 'exact', symbol: 'TMCV.NS' });
  });

  it.each([
    ['ltimindtree', 'LTM.NS'],
    ['ltim', 'LTM.NS'],
    ['mindtree', 'LTM.NS'],
    ['adani wilmar', 'AWL.NS'],
    ['policybazaar', 'POLICYBZR.NS'],
  ])('%s finds %s', (query, symbol) => {
    expect(resolveSymbol(query)).toMatchObject({ type: 'exact', symbol });
  });
});

describe('exchange suffixes', () => {
  it.each(['itc.bo', 'ITC.BO', 'itc.bse', 'itc.ns', 'ITC.NSE'])('%s resolves to ITC', (query) => {
    expect(resolveSymbol(query)).toMatchObject({ type: 'exact', symbol: 'ITC.NS' });
    expect(extractSymbol(query)).toBe('ITC.NS');
  });

  it('still finds BSE Limited itself', () => {
    expect(resolveSymbol('bse')).toMatchObject({ type: 'exact', symbol: 'BSE.NS' });
  });
});

describe('typos and real names still work', () => {
  it.each([
    ['swigy', 'SWIGGY.NS'],
    ['paytym', 'PAYTM.NS'],
    ['hul', 'HINDUNILVR.NS'],
    ['sbi', 'SBIN.NS'],
    ['coal india', 'COALINDIA.NS'],
    ['infosis', 'INFY.NS'],
    ['hindalko', 'HINDALCO.NS'],
    ['britania', 'BRITANNIA.NS'],
    ['pidlite', 'PIDILITIND.NS'],
    ['tata stel', 'TATASTEEL.NS'],
    ['icic bank', 'ICICIBANK.NS'],
    ['eternl', 'ETERNAL.NS'],
  ])('%s goes to %s', (query, symbol) => {
    const result = resolveSymbol(query);
    expect(['exact', 'confident']).toContain(result.type);
    expect(result.symbol).toBe(symbol);
  });

  it('puts Reliance first for "relaince"', () => {
    expect(symbolsOf('relaince')[0]).toBe('RELIANCE.NS');
  });
});

describe('a lone weak candidate', () => {
  it('is offered as a suggestion, not opened', () => {
    // "coal indai" has two related candidates; trimmed to its one strong match
    // it is still confident. A weak lone candidate must not be.
    for (const query of ['apple', 'sensex', 'amazon']) {
      expect(resolveSymbol(query).type).not.toBe('confident');
    }
  });
});
