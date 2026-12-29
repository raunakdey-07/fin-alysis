/**
 * Every band has a reason (tests/fixtures/nse-indices.json).
 *
 * NSE publishes the P/E and P/B of each index every day. The fixture holds six dates,
 * and the bands lie around the middle values. A band typed in by hand, or an index
 * value that the evidence does not give, fails here.
 *
 * To bring the bands up to date, add dates to the fixture, change the two numbers in
 * around(...) in lib/metrics/index.ts, and update the table in docs/scoring.md.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calculateValuationScore, inferSectorProfile } from '@/lib/metrics';
import type { StockFundamentals } from '@/types';
import evidence from './fixtures/nse-indices.json';

type Index = keyof typeof evidence.indices;

const middle = (values: (number | null)[]) => {
  const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
const pe = (...names: Index[]) => middle(names.map((name) => middle(evidence.indices[name].pe)));
const pb = (...names: Index[]) => middle(names.map((name) => middle(evidence.indices[name].pb)));

/** An estimate, because one-off gains flatter telecom's index and textiles has none. */
const ESTIMATED_PE = 32;
const INDUSTRIALS: Index[] = [
  'Nifty Capital Goods',
  'Nifty Auto',
  'Nifty Cement',
  'Nifty Construction',
  'Nifty Transportation & Logistics',
];

const SETS: [sector: string, pe: number, pb: number][] = [
  ['Banking & Financial Services', pe('Nifty Financial Services'), pb('Nifty Financial Services')],
  ['Information Technology', pe('Nifty IT'), pb('Nifty IT')],
  ['FMCG & Consumer', pe('Nifty India Consumption'), pb('Nifty India Consumption')],
  ['Pharma & Healthcare', pe('Nifty Healthcare'), pb('Nifty Healthcare')],
  ['Infrastructure & Industrials', pe(...INDUSTRIALS), pb(...INDUSTRIALS)],
  ['Energy & Utilities', pe('Nifty Energy'), pb('Nifty Energy')],
  ['Metals & Mining', pe('Nifty Metal'), pb('Nifty Metal')],
  ['Capital Markets', pe('Nifty Capital Markets'), pb('Nifty Capital Markets')],
  ['Telecommunication', ESTIMATED_PE, pb('Nifty Telecommunications')],
  ['Media', pe('Nifty Media'), pb('Nifty Media')],
  ['Chemicals', pe('Nifty Chemicals'), pb('Nifty Chemicals')],
  ['Real Estate', pe('Nifty Realty'), pb('Nifty Realty')],
  ['Textiles & Apparel', ESTIMATED_PE, pb('Nifty 500')],
  ['Other', pe('Nifty 500'), pb('Nifty 500')],
];

const documented = readFileSync(`${import.meta.dirname}/../docs/scoring.md`, 'utf8');

describe.each(SETS)('the bands for %s', (sector, indexPe, indexPb) => {
  const { profile } = inferSectorProfile(sector);

  it('lie around the middle value of its index', () => {
    const { peLow, peFair, peHigh, pbLow, pbFair, pbHigh } = profile;
    // The value in the code has one decimal for a P/E and two for a P/B.
    [peLow, peFair, peHigh].forEach((edge, i) =>
      expect(Math.abs(edge - indexPe * [0.7, 1.65, 2.6][i])).toBeLessThanOrEqual(0.7)
    );
    [pbLow, pbFair, pbHigh].forEach((edge, i) =>
      expect(Math.abs(edge - indexPb * [0.65, 1.95, 3.25][i])).toBeLessThanOrEqual(0.08)
    );
  });

  it('add and take nothing for a company valued like its index', () => {
    const typical = { peRatio: indexPe, pbRatio: indexPb, eps: 10, bookValue: 100 } as StockFundamentals;
    expect(calculateValuationScore(typical, profile).score).toBe(50);
  });

  it('are the ones in docs/scoring.md', () => {
    const { peLow, peFair, peHigh, pbLow, pbFair, pbHigh } = profile;
    expect(documented).toContain(`| ${peLow}, ${peFair}, ${peHigh} | ${pbLow}, ${pbFair}, ${pbHigh} |`);
  });
});
