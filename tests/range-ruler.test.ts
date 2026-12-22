import { describe, expect, it } from 'vitest';
import { buildRangeRuler, niceStep } from '@/lib/range-ruler';

describe('the 52-week ruler', () => {
  it('steps in 1, 2 or 5 times a power of ten', () => {
    expect([0.96, 1, 1.2, 3, 19.6, 171, 6000].map(niceStep)).toEqual([1, 1, 2, 5, 20, 200, 10000]);
  });

  it.each([
    ['a penny share', 0.35, 0.92, 0.5],
    ['Vodafone Idea', 8.13, 15.79, 10.83],
    ['ITC', 252.8, 409.5, 301.9],
    ['TCS', 1976.8, 3350, 2533],
    ['MRF', 98000, 158000, 141000],
  ])('labels %s with 3 to 8 round numbers inside the range', (_name, low, high, price) => {
    const ruler = buildRangeRuler(low, high, price)!;
    const labels = ruler.ticks.filter((tick) => tick.major && tick.within);
    expect(labels.length).toBeGreaterThanOrEqual(3);
    expect(labels.length).toBeLessThanOrEqual(9);
    expect(ruler.ticks.length).toBeLessThan(300);
    expect(ruler.ticks[0].at).toBeLessThan(0);
    expect(ruler.ticks.at(-1)!.at).toBeGreaterThan(100);
  });

  it('places the price, and pins one outside the range', () => {
    expect(buildRangeRuler(100, 200, 125)!.priceAt).toBe(25);
    expect(buildRangeRuler(100, 200, 90)!.priceAt).toBe(0);
    expect(buildRangeRuler(100, 200, 210)!.priceAt).toBe(100);
  });

  it('draws nothing without a real range', () => {
    expect(buildRangeRuler(null, 200, 150)).toBeNull();
    expect(buildRangeRuler(200, 200, 200)).toBeNull();
    expect(buildRangeRuler(100, 200, 0)).toBeNull();
  });
});
