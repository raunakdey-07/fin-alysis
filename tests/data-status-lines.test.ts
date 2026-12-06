import { describe, expect, it } from 'vitest';
import { asSentence, describeDataSources } from '@/components/home/data-status-lines';

const facts = {
  unknownSymbol: false,
  priceDetail: 'Live quote, retrieved 4 minutes ago.',
  basis: 'consolidated',
  figuresDate: '31 Mar 2026',
  fetchedOn: '6 Dec 2026',
  sources: ['Yahoo Finance', 'Screener.in'],
  confidence: 'Both sources answered directly.',
  priceHeldFor: '5 minutes',
  figuresHeldFor: '30 days',
};

describe('the "For this page" text', () => {
  it('starts every sentence with a capital', () => {
    const text = describeDataSources(facts);
    expect(text).toBe(
      'Price: Live quote, retrieved 4 minutes ago. ' +
        'Consolidated company figures for the year to 31 Mar 2026, read 6 Dec 2026. ' +
        'Sources: Yahoo Finance and Screener.in. ' +
        'Confidence: both sources answered directly. ' +
        'Held for price 5 minutes, company figures 30 days.'
    );
    for (const sentence of text.split('. ')) {
      expect(sentence, sentence).toMatch(/^[A-Z]/);
    }
  });

  it('does the same when figures and sources are missing', () => {
    const text = describeDataSources({
      ...facts,
      priceDetail: null,
      basis: null,
      figuresDate: null,
      fetchedOn: null,
      sources: [],
      priceHeldFor: null,
      figuresHeldFor: null,
    });
    expect(text).toBe(
      'Price: not retrieved. Company figures: not retrieved. Sources: none asked for. ' +
        'Confidence: both sources answered directly. Held for price —, company figures —.'
    );
  });

  it('says no lookup was made for a ticker outside the list', () => {
    expect(describeDataSources({ ...facts, unknownSymbol: true })).toMatch(/^No lookup was made\./);
  });

  it('only changes the first letter', () => {
    expect(asSentence('consolidated company figures')).toBe('Consolidated company figures');
    expect(asSentence('')).toBe('');
  });
});
