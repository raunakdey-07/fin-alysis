/**
 * The ruler behind the 52-week range.
 *
 * Works out where the ticks go and which carry a number. Kept apart from the
 * drawing so that the arithmetic can be tested on real prices, from a ₹8 share
 * to a ₹1,40,000 one.
 */
export interface RulerTick {
  /** Position along the range, 0 at the low and 100 at the high. Runs past both. */
  at: number;
  value: number;
  major: boolean;
  /** Halfway between two majors, drawn a little longer than the rest. */
  half: boolean;
  /** Inside the 52-week range, rather than on the rule beyond it. */
  within: boolean;
}

export interface RangeRuler {
  ticks: RulerTick[];
  /** Where the price sits, pinned to the ends. */
  priceAt: number;
}

/** The smallest printed-rule step (1, 2 or 5 times a power of ten) not below `rough`. */
export function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(rough));
  const lead = rough / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power;
}

/** How far the rule runs past each end, as a share of the range. */
const OVERRUN = 1;
const MOST_MAJORS = 8;
const MINORS_PER_MAJOR = 10;

export function buildRangeRuler(
  low: number | null,
  high: number | null,
  price: number
): RangeRuler | null {
  if (low === null || high === null || !(high > low) || !(price > 0)) return null;

  const span = high - low;
  const major = niceStep(span / MOST_MAJORS);
  const minor = major / MINORS_PER_MAJOR;
  const at = (value: number) => ((value - low) / span) * 100;

  const first = Math.ceil((low - span * OVERRUN) / minor);
  const last = Math.floor((high + span * OVERRUN) / minor);
  const ticks: RulerTick[] = [];
  for (let index = first; index <= last; index += 1) {
    const value = Number((index * minor).toPrecision(12));
    ticks.push({
      at: at(value),
      value,
      major: index % MINORS_PER_MAJOR === 0,
      half: Math.abs(index % MINORS_PER_MAJOR) === MINORS_PER_MAJOR / 2,
      within: value >= low && value <= high,
    });
  }

  return { ticks, priceAt: Math.max(0, Math.min(100, at(price))) };
}
