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
});
