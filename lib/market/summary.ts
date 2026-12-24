/**
 * What the market page says, worked out from the numbers alone.
 *
 * Kept free of fetching and drawing so the sentences and the scale can be
 * tested against a real session.
 */
import { formatExchangeDate, formatExchangeTime } from '@/lib/format';
import { niceStep } from '@/lib/range-ruler';

export interface Mover {
  /** Bare ticker, as in ITC. */
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
}

export interface IndexReading {
  symbol: string;
  name: string;
  exchange: 'NSE' | 'BSE';
  level: number;
  change: number;
  changePercent: number;
  previousClose: number;
  quotedAt: string | null;
  /** The session so far: how far through the session (0 to 1), and the level. */
  line: [number, number][];
  /** The exchange's own close, set by the auction after the last trade. */
  official?: boolean;
}

export interface MarketPayload {
  session: 'open' | 'closed';
  quotedAt: string | null;
  /** An earlier reading, shown because the provider is not answering now. */
  stale?: boolean;
  indices: IndexReading[];
  /** Every Nifty 50 company that answered, biggest fall first. */
  movers: Mover[];
}

export interface Breadth {
  up: number;
  down: number;
  flat: number;
  total: number;
}

/** Counted on the unrounded move, which is how NSE counts advances and declines. */
export function breadthOf(movers: Mover[]): Breadth {
  const up = movers.filter((mover) => mover.changePercent > 0).length;
  const down = movers.filter((mover) => mover.changePercent < 0).length;
  return { up, down, flat: movers.length - up - down, total: movers.length };
}

export const INDEX_SIZE = 50;

/** The page's headline: what most of the index did, in the tense of the session. */
export function marketHeadline(market: MarketPayload | null): string {
  if (!market) return 'The market today';
  const open = market.session === 'open';
  const { up, down, total } = breadthOf(market.movers);

  if (total > 0) {
    if (up === down) return open ? 'The Nifty 50 is evenly split' : 'The Nifty 50 split evenly';
    const count = Math.max(up, down);
    const did = up > down ? (open ? 'are up' : 'rose') : open ? 'are down' : 'fell';
    const whole = total === INDEX_SIZE ? `the Nifty ${INDEX_SIZE}` : `${total} Nifty 50 companies`;
    return `${count === total ? 'All' : count} of ${whole} ${did}`;
  }

  const nifty = market.indices.find((index) => index.symbol === '^NSEI') ?? market.indices[0];
  if (!nifty) return 'The market today';
  const size = Math.abs(nifty.changePercent).toFixed(2);
  if (size === '0.00') return `The ${nifty.name} ${open ? 'is' : 'ended'} flat`;
  const did = nifty.changePercent > 0 ? (open ? 'is up' : 'rose') : open ? 'is down' : 'fell';
  return `The ${nifty.name} ${did} ${size}%`;
}

const LATE_MS = 5 * 60_000;

/**
 * What a reader comparing an index with another site has to know: that it is
 * from an earlier moment than the rest of the page, or not the close yet.
 */
export function indexNotes(market: MarketPayload): string[] {
  const newest = market.quotedAt ? Date.parse(market.quotedAt) : NaN;
  const late = market.indices.flatMap((index) => {
    const lateMs = index.quotedAt ? newest - Date.parse(index.quotedAt) : 0;
    if (!(lateMs >= LATE_MS)) return [];
    const day = formatExchangeDate(index.quotedAt);
    if (day !== formatExchangeDate(market.quotedAt)) return [`${index.name}: still the close of ${day}.`];
    if (index.official) return [];
    return [
      `${index.name}: as of ${formatExchangeTime(index.quotedAt)}, ${Math.round(lateMs / 60_000)} minutes behind the other prices.`,
    ];
  });
  if (market.session === 'open' || market.stale) return late;

  const unsettled = market.indices.filter((index) => !index.official).map((index) => index.name);
  if (unsettled.length === 0) return late;
  return [...late, `${unsettled.join(' and ')}: last traded level. The official close can differ slightly.`];
}

/** The biggest rises and falls, biggest first. A company that did not rise is never a gainer. */
export function topMovers(movers: Mover[], count = 5): { gainers: Mover[]; losers: Mover[] } {
  // Judged on the move as printed, so "0.00%" is in neither list.
  const printed = (mover: Mover) => Math.round(mover.changePercent * 100);
  const byMove = [...movers].sort((a, b) => b.changePercent - a.changePercent);
  return {
    gainers: byMove.filter((mover) => printed(mover) > 0).slice(0, count),
    losers: byMove
      .filter((mover) => printed(mover) < 0)
      .reverse()
      .slice(0, count),
  };
}

export interface MoveRule {
  from: number;
  to: number;
  step: number;
  marks: { value: number; at: number; major: boolean }[];
}

/** Where a move sits on the rule, 0 to 100. */
export function positionOnRule(rule: Pick<MoveRule, 'from' | 'to'>, value: number): number {
  return ((value - rule.from) / (rule.to - rule.from)) * 100;
}

const MOST_MAJORS = 8;
const MINORS_PER_MAJOR = 5;
/** On a quiet day the rule still spans at least this much, so noise is not magnified. */
const LEAST_SPAN = 2;

/** The rule every company is marked on. It always includes zero. */
export function buildMoveRule(moves: number[]): MoveRule | null {
  if (moves.length === 0) return null;
  let low = Math.min(0, ...moves);
  let high = Math.max(0, ...moves);
  if (high - low < LEAST_SPAN) {
    const spare = (LEAST_SPAN - (high - low)) / 2;
    low -= spare;
    high += spare;
  }

  const step = niceStep((high - low) / MOST_MAJORS);
  const minor = step / MINORS_PER_MAJOR;
  const first = Math.floor(low / step) * MINORS_PER_MAJOR;
  const last = Math.ceil(high / step) * MINORS_PER_MAJOR;
  const clean = (value: number) => Number(value.toPrecision(10));
  const range = { from: clean(first * minor), to: clean(last * minor) };

  const marks: MoveRule['marks'] = [];
  for (let index = first; index <= last; index += 1) {
    const value = clean(index * minor);
    marks.push({ value, at: positionOnRule(range, value), major: index % MINORS_PER_MAJOR === 0 });
  }
  return { ...range, step, marks };
}

/** Index of the company whose move is nearest to `value`. */
export function nearestMover(movers: Mover[], value: number): number {
  let best = 0;
  movers.forEach((mover, index) => {
    if (Math.abs(mover.changePercent - value) < Math.abs(movers[best].changePercent - value)) best = index;
  });
  return best;
}

/**
 * One word for the breadth, in the vocabulary of Recent trading.
 *
 * Six in ten movers on one side is the line. Unchanged companies are left out
 * of the share, because they took neither side.
 */
export function moodOf({ up, down }: Breadth): 'buoyant' | 'steady' | 'soft' | null {
  if (up + down === 0) return null;
  const share = up / (up + down);
  return share >= 0.6 ? 'buoyant' : share <= 0.4 ? 'soft' : 'steady';
}
