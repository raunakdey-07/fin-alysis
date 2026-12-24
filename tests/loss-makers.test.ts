/**
 * Loss-makers and negative net worth (#28).
 *
 * Screener leaves P/E blank for a loss-maker and P/B and ROE blank when net
 * worth is negative. Those blanks used to be scored as "not published", so a
 * loss-maker below book read "Favourable" on P/B alone, and Vodafone Idea
 * read "Mixed". The blanks are findings, and are now scored as such.
 */
import { describe, expect, it } from 'vitest';
import { parseFundamentalsHtml } from '@/lib/fundamentals';
import {
  calculateBusinessQualityScore,
  calculateMetrics,
  calculateValuationScore,
  describeVerdict,
  hasNegativeEquity,
  inferSectorProfile,
  isLossMaking,
} from '@/lib/metrics';
import type { StockFundamentals } from '@/types';
import { SCREENER_LOSSMAKING } from './fixtures/screener';

function fundamentals(overrides: Partial<StockFundamentals> = {}): StockFundamentals {
  return {
    symbol: 'TEST',
    companyName: 'Test Industries Limited',
    peRatio: 20,
    pbRatio: 2,
    dividendYield: 1.2,
    eps: 10,
    bookValue: 100,
    faceValue: 10,
    sector: 'Capital Goods',
    industry: null,
    roe: 18,
    roce: 20,
    periodEnd: '2026-03-31',
    fetchedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  };
}

const capital = inferSectorProfile('Capital Goods').profile;

describe('isLossMaking and hasNegativeEquity', () => {
  it('reads the sign of the latest EPS and book value', () => {
    expect(isLossMaking({ eps: -0.34 })).toBe(true);
    expect(isLossMaking({ eps: 0 })).toBe(false);
    expect(isLossMaking({ eps: null })).toBe(false);
    expect(hasNegativeEquity({ bookValue: -3.26 })).toBe(true);
    expect(hasNegativeEquity({ bookValue: 0 })).toBe(false);
    expect(hasNegativeEquity({ bookValue: null })).toBe(false);
  });
});

describe('valuation', () => {
  it('no longer reads a loss-maker below book as favourable', () => {
    // EPS -6.2, P/B 0.7: on main this scored 60, "favourable", on P/B alone.
    const loss = calculateValuationScore(fundamentals({ peRatio: null, eps: -6.2, pbRatio: 0.7 }), capital);
    expect(loss.score).toBe(42);
    expect(loss.verdict).toBe('mixed');
    expect(loss.available).toBe(2);
    expect(loss.highlights[0]).toBe(
      "Loss-making: the latest full year's EPS was -6.20, so there are no earnings to support the price"
    );
  });

  it('scores a loss no better than the dearest P/E band', () => {
    const loss = calculateValuationScore(fundamentals({ peRatio: null, eps: -1, pbRatio: null }), capital);
    const dearest = calculateValuationScore(fundamentals({ peRatio: capital.peHigh + 1, pbRatio: null }), capital);
    expect(loss.score).toBe(dearest.score);
  });

  it('scores negative net worth no better than the dearest P/B band', () => {
    const negative = calculateValuationScore(fundamentals({ peRatio: null, eps: null, pbRatio: null, bookValue: -5 }), capital);
    const dearest = calculateValuationScore(fundamentals({ peRatio: null, eps: null, pbRatio: capital.pbHigh + 1 }), capital);
    expect(negative.score).toBe(dearest.score);
    expect(negative.highlights[0]).toMatch(/^Net worth is negative \(book value -5\.00 a share\)/);
  });

  it('still lists a blank P/E as not published for a company that made money', () => {
    const blank = calculateValuationScore(fundamentals({ peRatio: null, eps: 3, pbRatio: 0.7 }), capital);
    expect(blank.missing).toEqual(['P/E']);
    expect(blank.available).toBe(1);
  });
});

describe('business quality', () => {
  it('reads negative net worth as weaker than any ROE band', () => {
    const negative = calculateBusinessQualityScore(
      fundamentals({ roe: null, roce: null, dividendYield: null, bookValue: -5 }),
      capital
    );
    const weakest = calculateBusinessQualityScore(
      fundamentals({ roe: capital.roeWeak - 1, roce: null, dividendYield: null }),
      capital
    );
    expect(negative.available).toBe(1);
    expect(negative.missing).toEqual(['ROCE', 'Dividend yield']);
    expect(negative.score!).toBeLessThan(weakest.score!);
  });

  it('never scores the positive ROE that a loss over negative equity produces', () => {
    // -10 / -50 = +20%: arithmetically positive, economically the opposite.
    const spurious = calculateBusinessQualityScore(
      fundamentals({ roe: 20, roce: null, dividendYield: null, bookValue: -50 }),
      capital
    );
    expect(spurious.highlights.join(' ')).not.toMatch(/strong/);
    expect(spurious.highlights[0]).toMatch(/^Net worth is negative/);
  });
});

describe('Vodafone Idea, from the parsed page', () => {
  it('reads cautious on both scores and overall, where main read "mixed"', () => {
    const vi = parseFundamentalsHtml(SCREENER_LOSSMAKING, 'IDEA')!;
    const metrics = calculateMetrics(vi);

    expect(metrics.valuation.score).toBe(17);
    expect(metrics.valuation.verdict).toBe('cautious');
    expect(metrics.valuation.missing).toEqual([]);
    expect(metrics.businessQuality.score).toBe(24);
    expect(metrics.businessQuality.verdict).toBe('cautious');
    expect(describeVerdict(metrics).headline).toBe('Screening reads cautious');
  });
});

describe('profitable companies are untouched', () => {
  it('scores an ITC-like company on its figures alone', () => {
    const itc = calculateMetrics(
      fundamentals({
        peRatio: 21.3,
        pbRatio: 5.67,
        eps: 15.6,
        bookValue: 54.3,
        dividendYield: 4.7,
        roe: 29.6,
        roce: 38.6,
        sector: 'Fast Moving Consumer Goods',
      })
    );
    expect(itc.businessQuality.score).toBe(82);
    // P/E and P/B are both inside their bands, so valuation stays at the start.
    expect(itc.valuation.score).toBe(50);
  });
});
