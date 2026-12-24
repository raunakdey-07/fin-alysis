/**
 * The site describes numbers and gives no opinion on a share.
 *
 * That is a promise to readers and to the regulator: Fin-alysis is an
 * educational project without a SEBI registration. So every word the scoring
 * can print is read here, for every set of bands and across each scale.
 */
import { describe, expect, it } from 'vitest';
import { VERDICT_STYLE } from '@/components/home/score-style';
import { NOT_ADVICE, NOT_REGISTERED } from '@/components/notice-text';
import stocks from '@/data/stocks.json';
import { EXPLANATIONS } from '@/lib/education';
import { calculateMetrics, describeVerdict, inferSectorProfile } from '@/lib/metrics';
import { figureScales } from '@/lib/metrics/scales';
import type { StockFundamentals } from '@/types';

const OPINION =
  /favou?rabl|unfavou?rabl|cautious|attractive|cheap|expensive|undervalued|overvalued|fair (?:price|value|band)|above fair|value-friendly|healthy|\bstrong|\bweak|stronger|weaker|good buy|\b(?:buy|sell|hold|accumulate|avoid|outperform|target)\b/i;

const profiles = [
  ...new Map(
    stocks.map((entry) => {
      const { profile } = inferSectorProfile(entry.sector, entry.industry);
      return [profile.label, { profile, sector: entry.sector, industry: entry.industry }] as const;
    }),
  ).values(),
];

const figures = (over: Partial<StockFundamentals>) =>
  ({ symbol: 'TEST', eps: 10, bookValue: 100, roe: null, roce: null, dividendYield: null, peRatio: null, pbRatio: null, ...over }) as StockFundamentals;

/** Everything the scoring prints for one company. */
function printed(fundamentals: StockFundamentals): string[] {
  const metrics = calculateMetrics(fundamentals);
  const verdict = describeVerdict(metrics);
  return [verdict.headline, verdict.summary, verdict.basis, ...metrics.valuation.highlights, ...metrics.businessQuality.highlights];
}

describe('no word of the scoring is an opinion on a share', () => {
  it('reads every band of every sector', () => {
    expect(profiles.length).toBeGreaterThan(10);
    for (const { profile, sector, industry } of profiles) {
      for (const scale of figureScales(profile)) {
        for (const zone of scale.zones) {
          const text = [zone.word, ...printed(figures({ sector, industry, [scale.key]: (zone.from + zone.to) / 2 }))].join(' ');
          expect(text, `${profile.label}, ${scale.label}`).not.toMatch(OPINION);
        }
      }
    }
  });
  it('reads the extremes: all high, all low, a loss, negative net worth and nothing', () => {
    const cases = [
      { roe: 60, roce: 60, dividendYield: 5, peRatio: 5, pbRatio: 0.3 },
      { roe: 1, roce: 1, dividendYield: 0, peRatio: 300, pbRatio: 80 },
      { eps: -5, bookValue: -10 },
      {},
    ];
    for (const { sector, industry } of profiles) {
      for (const over of cases) expect(printed(figures({ sector, industry, ...over })).join(' ')).not.toMatch(OPINION);
    }
  });
  it('labels a score by where it sits', () => {
    expect(Object.values(VERDICT_STYLE).map((style) => style.label)).toEqual([
      'Above the middle', 'Around the middle', 'Below the middle', 'Not scored',
    ]);
    expect(EXPLANATIONS.scores.meaning).not.toMatch(OPINION);
  });
});

describe('what the first visit and the footer say', () => {
  it('says what the site is, who it is not, and that it gives no advice', () => {
    expect(NOT_REGISTERED).toMatch(/educational project/);
    expect(NOT_REGISTERED).toMatch(/not registered with SEBI/);
    expect(NOT_ADVICE).toMatch(/advice/);
  });
});
