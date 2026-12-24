import { describe, expect, it } from 'vitest';
import { describeDataSources } from '@/components/home/data-status-lines';

const facts = {
  unknownSymbol: false,
  priceSource: 'Yahoo Finance',
  priceDetail: 'Live quote, retrieved 4 minutes ago.',
  figuresSource: 'Screener.in (public company page, consolidated figures)',
  basis: 'consolidated',
  figuresDate: '31 Mar 2026',
  fetchedOn: '6 Dec 2026',
};

describe('the data sources list', () => {
  it('gives the price and the figures a line each, and says nothing twice', () => {
    expect(describeDataSources(facts)).toEqual([
      'Price: Yahoo Finance. Live quote, retrieved 4 minutes ago.',
      'Company figures: Screener.in, consolidated, year to 31 Mar 2026, read 6 Dec 2026.',
    ]);
  });

  it('says what was not retrieved', () => {
    expect(
      describeDataSources({
        ...facts, priceSource: '—', priceDetail: null, figuresSource: null, basis: null, figuresDate: null, fetchedOn: null,
      })
    ).toEqual(['Price: not retrieved.', 'Company figures: not retrieved.']);
  });

  it('says the figures are on their way while they are', () => {
    const waiting = { ...facts, figuresSource: null, basis: null, figuresDate: null, fetchedOn: null, loading: true };
    expect(describeDataSources(waiting)[1]).toBe('Company figures: on their way.');
  });

  it('says no lookup was made for a ticker outside the list', () => {
    expect(describeDataSources({ ...facts, unknownSymbol: true })[0]).toMatch(/^No lookup was made\./);
  });
});
