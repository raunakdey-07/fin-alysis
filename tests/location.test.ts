import { describe, expect, it } from 'vitest';
import { hrefFor, symbolFromSearch } from '@/components/home/location';
import { isSidewaysDrag } from '@/components/ui/use-scrub';

describe('what the address shows', () => {
  it.each([
    ['', null], ['?symbol=', null], ['?utm_source=x', null], ['?symbol=<script>', null],
    ['?symbol=ITC', 'ITC.NS'], ['?symbol=itc.ns', 'ITC.NS'], ['?symbol=ITC.BO', 'ITC.NS'], ['?symbol=M%26M', 'M&M.NS'],
  ])('%s shows %s', (search, symbol) => expect(symbolFromSearch(search)).toBe(symbol));

  it.each([['ITC', 'ITC.NS'], ['M&M', 'M&M.NS'], ['BAJAJ-AUTO.NS', 'BAJAJ-AUTO.NS']])(
    'a link to %s leads to it',
    (symbol, shown) => expect(symbolFromSearch(new URL(hrefFor(symbol), 'https://x.test').search)).toBe(shown)
  );
  it('null is the market page', () => expect(hrefFor(null)).toBe('/'));
});

describe('a finger on a scale', () => {
  const start = { x: 100, y: 100 };
  it('drags when it moves sideways', () => {
    expect(isSidewaysDrag(start, { x: 90, y: 103 })).toBe(true);
  });
  it('is scrolling, or still, otherwise', () => {
    expect(isSidewaysDrag(start, { x: 108, y: 130 })).toBe(false);
    expect(isSidewaysDrag(start, { x: 102, y: 100 })).toBe(false);
  });
});
