/**
 * The scales the page draws must agree with the functions that score.
 */
import { describe, expect, it } from 'vitest';
import {
  BASE_SCORE,
  calculateBusinessQualityScore,
  calculateMetrics,
  calculateValuationScore,
  inferSectorProfile,
} from '@/lib/metrics';
import { figureScales, pointsFor, positionOn, reachableRange, zoneFor } from '@/lib/metrics/scales';
import type { StockFundamentals } from '@/types';

const SECTORS = [
  'Banking & Financial Services', 'Information Technology', 'FMCG & Consumer', 'Pharma & Healthcare',
  'Infrastructure & Industrials', 'Energy & Utilities', 'Metals & Mining', 'Chemicals', 'Real Estate',
  'Telecom & Media', 'Textiles & Apparel', 'Capital Markets', 'Media', 'Other',
];

const ITC: StockFundamentals = {
  symbol: 'ITC', companyName: 'ITC Ltd', peRatio: 20, pbRatio: 5.3, dividendYield: 4.8, eps: 16.51,
  bookValue: 57, faceValue: 1, sector: 'FMCG & Consumer', industry: 'Diversified FMCG', roe: 29.3,
  roce: 38.9, periodEnd: '2026-03-31', fetchedAt: '2026-12-22T00:00:00.000Z',
};

describe('contributions', () => {
  it('sum with the starting 50 to the score', () => {
    const { valuation, businessQuality } = calculateMetrics(ITC);
    for (const score of [valuation, businessQuality]) {
      const sum = score.contributions.reduce((total, entry) => total + entry.delta, BASE_SCORE);
      expect(sum).toBe(score.score);
    }
    expect(businessQuality.contributions).toEqual([
      { label: 'ROE', delta: 18 },
      { label: 'ROCE', delta: 10 },
      { label: 'Dividend yield', delta: 4 },
    ]);
  });

  it('list only the figures that counted', () => {
    const { valuation } = calculateMetrics({ ...ITC, pbRatio: null });
    expect(valuation.contributions).toEqual([{ label: 'P/E', delta: 15 }]);
  });
});

describe.each(SECTORS)('the scales for %s', (sector) => {
  const { profile } = inferSectorProfile(sector);
  const scales = figureScales(profile);

  it('cover the scale end to end with no gap', () => {
    for (const scale of scales) {
      expect(scale.zones[0].from).toBe(0);
      expect(scale.zones.at(-1)!.to).toBe(scale.max);
      scale.zones.slice(1).forEach((zone, index) => expect(zone.from).toBe(scale.zones[index].to));
      for (const zone of scale.zones) expect(zone.to).toBeGreaterThan(zone.from);
    }
  });

  it('print the points the scoring gives, all the way along', () => {
    for (const scale of scales) {
      for (let share = 1; share < 200; share += 1) {
        const value = (scale.max * share) / 200;
        const zone = zoneFor(scale, value, profile);
        expect(zone.delta, `${scale.label} at ${value}`).toBe(pointsFor(scale, value, profile));
        expect(value).toBeGreaterThanOrEqual(zone.from);
        expect(value).toBeLessThanOrEqual(zone.to);
      }
    }
  });
});

describe('edges and ends', () => {
  const { profile } = inferSectorProfile('FMCG & Consumer');
  const scale = (key: string) => figureScales(profile).find((entry) => entry.key === key)!;

  it('puts a figure on an edge where the scoring puts it', () => {
    // A P/E exactly on the lower edge is in range, not below it; an ROE on its edge is very high.
    expect(zoneFor(scale('peRatio'), profile.peLow, profile).word).toBe('In range');
    expect(zoneFor(scale('peRatio'), profile.peLow - 0.01, profile).word).toBe('Below the band');
    expect(zoneFor(scale('roe'), profile.roeStrong, profile).word).toBe('Very high');
  });

  it('pins a figure past either end', () => {
    expect(positionOn({ max: 40 }, 63)).toBe(100);
    expect(positionOn({ max: 40 }, -1.72)).toBe(0);
    expect(zoneFor(scale('roce'), 63, profile).word).toBe('High');
    expect(zoneFor(scale('roce'), -1.72, profile).word).toBe('Low');
  });

  it('leaves ROCE out for lenders, as the score does', () => {
    const lender = inferSectorProfile('Banking & Financial Services').profile;
    expect(figureScales(lender).map((entry) => entry.key)).not.toContain('roce');
  });
});

describe('the range a score can reach', () => {
  it('is what the scoring gives at its best and worst', () => {
    const { profile } = inferSectorProfile('FMCG & Consumer');
    expect(reachableRange('businessQuality', profile)).toEqual({ low: 24, high: 82 });
    expect(reachableRange('valuation', profile)).toEqual({ low: 17, high: 75 });
    const best = { ...ITC, roe: 90, roce: 90, dividendYield: 9, peRatio: 5, pbRatio: 0.5 };
    expect(calculateBusinessQualityScore(best, profile).score).toBe(82);
    expect(calculateValuationScore(best, profile).score).toBe(75);
  });
});
