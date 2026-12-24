import { describe, expect, it } from 'vitest';
import { buildChecks } from '@/components/home/verdict-checks';
import { calculateMetrics, describeVerdict } from '@/lib/metrics';
import type { StockFundamentals } from '@/types';

const ITC: StockFundamentals = {
  symbol: 'ITC', companyName: 'ITC Ltd', peRatio: 20, pbRatio: 5.3, dividendYield: 4.8, eps: 16.51,
  bookValue: 57, faceValue: 1, sector: 'FMCG & Consumer', industry: null, roe: 29.3, roce: 38.9,
  periodEnd: '2026-03-31', fetchedAt: '2026-12-22T00:00:00.000Z',
};
const checksFor = (change: Partial<StockFundamentals>) => {
  const fundamentals = { ...ITC, ...change };
  return buildChecks(fundamentals, describeVerdict(calculateMetrics(fundamentals)));
};

describe('worth checking', () => {
  it('is empty when the scales already say everything', () => {
    expect(checksFor({})).toEqual([]);
  });
  it('names a loss, and does not also ask where the P/E went', () => {
    const checks = checksFor({ peRatio: null, eps: -2.5 });
    expect(checks).toHaveLength(1);
    expect(checks[0]).toContain('a loss of ₹2.50 a share');
  });
  it('names a negative net worth once, not as a missing ROE too', () => {
    const checks = checksFor({ bookValue: -4.09, pbRatio: null, roe: null });
    expect(checks.filter((check) => /owes more than it owns/.test(check))).toHaveLength(1);
    expect(checks.join(' ')).not.toContain('No return on equity');
  });
  it('only says there was no loss when earnings were published', () => {
    expect(checksFor({ peRatio: null })[0]).toContain('was not a loss');
    expect(checksFor({ peRatio: null, eps: null })[0]).not.toContain('loss');
  });
  it('says when most figures are missing', () => {
    expect(checksFor({ peRatio: null, pbRatio: null, roe: null, eps: null }).at(-1)).toMatch(/^Only \d+% of the figures/);
  });
  it('says when a very low P/E is probably a one-off gain', () => {
    expect(checksFor({ peRatio: 0.5 })[0]).toMatch(/^A P\/E of 0\.5\S* usually means a one-off gain/);
    expect(checksFor({ peRatio: 3 }).join(' ')).not.toContain('one-off');
  });
});

describe('a close call', () => {
  // General market bands: ROE is strong from 18%, ROCE from 15%.
  const PLAIN = { sector: null, peRatio: 25, pbRatio: 4, roe: 17.9, roce: 16, dividendYield: 1, eps: 5, bookValue: 50 };
  it('names the figure that decides the reading, and what it would become', () => {
    expect(checksFor(PLAIN)).toEqual([
      'This is a close call. With ROE at 18.10% instead of 17.90%, it would score above the middle.',
    ]);
    expect(checksFor({ ...PLAIN, peRatio: 15.2, roe: 19, roce: 12 })).toEqual([
      'This is a close call. With P/E at 14.90x instead of 15.20x, it would score above the middle.',
    ]);
  });
  it('is not mentioned when the edge is near but the reading would stay', () => {
    expect(checksFor({ ...PLAIN, peRatio: 25, pbRatio: 4, roe: 18.1, roce: 9 })).toEqual([]);
  });
  it('is not mentioned when no figure is near an edge', () => {
    expect(checksFor({ ...PLAIN, roe: 14, roce: 20 })).toEqual([]);
  });
});
