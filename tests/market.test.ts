/**
 * The market page, checked against a real session: Yahoo Finance's answers after
 * the close on 22 Dec 2026, when NSE published 15 up, 34 down and 1 unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import nifty50 from '@/data/nifty50.json';
import stocks from '@/data/stocks.json';
import cache from '@/lib/cache';
import { batches, BATCH_SIZE, FEWEST_MOVERS, getMarket, readMarket, shortName } from '@/lib/market';
import {
  breadthOf,
  buildMoveRule,
  marketHeadline,
  moodOf,
  nearestMover,
  positionOnRule,
  topMovers,
  type MarketPayload,
  type Mover,
} from '@/lib/market/summary';
import { parseYahooIndexSession, parseYahooMoves } from '@/lib/yahoo';

const fixture = JSON.parse(readFileSync('tests/fixtures/market-close.json', 'utf8'));
const sessions = ['^NSEI', '^BSESN'].map((symbol) => parseYahooIndexSession(fixture.charts[symbol], symbol));
const moves = parseYahooMoves(fixture.spark);
const EVENING = Date.parse('2026-12-22T12:30:00Z');
const market = readMarket(sessions, moves, EVENING)!;

const mover = (symbol: string, changePercent: number): Mover => ({ symbol, name: symbol, price: 100, changePercent });
const withMovers = (changes: number[], session: MarketPayload['session'] = 'closed'): MarketPayload => ({
  ...market,
  session,
  movers: changes.map((change, index) => mover(`C${index}`, change)),
});

describe('the Nifty 50 list', () => {
  it('has 50 companies, all in the stock list', () => {
    const known = new Set(stocks.map((entry) => entry.symbol));
    expect(new Set(nifty50.symbols).size).toBe(50);
    expect(nifty50.symbols.filter((symbol) => !known.has(`${symbol}.NS`))).toEqual([]);
  });
  it('fits the provider limit of 20 symbols a request', () => {
    expect(batches(nifty50.symbols, BATCH_SIZE).map((batch) => batch.length)).toEqual([20, 20, 10]);
  });
});

describe('a real session', () => {
  it('counts what NSE counted', () => {
    expect(breadthOf(market.movers)).toEqual({ up: 15, down: 34, flat: 1, total: 50 });
    expect(marketHeadline(market)).toBe('34 of the Nifty 50 fell');
    expect(moodOf(breadthOf(market.movers))).toBe('soft');
  });
  it('names the same leaders as NSE', () => {
    const { gainers, losers } = topMovers(market.movers);
    expect(gainers.map((entry) => entry.symbol)).toEqual(['TITAN', 'JSWSTEEL', 'TCS', 'POWERGRID', 'ULTRACEMCO']);
    expect(losers.map((entry) => entry.symbol)).toEqual(['ASIANPAINT', 'SBILIFE', 'SHRIRAMFIN', 'TATACONSUM', 'BAJFINANCE']);
  });
  it('reads the level, the move and the line of an index', () => {
    const [nifty] = market.indices;
    expect(nifty).toMatchObject({ name: 'Nifty 50', level: 25465.2 });
    expect(nifty.change).toBeCloseTo(-97.35, 2);
    expect(nifty.changePercent).toBeCloseTo(-0.38, 2);
    expect(nifty.previousClose).toBeCloseTo(25562.55, 2);
    expect(nifty.line[0][0]).toBe(0);
    expect(nifty.line.at(-1)).toEqual([1, 25465.2]);
  });
  it('is closed in the evening and open during the session', () => {
    expect(market.session).toBe('closed');
    const noon = Date.parse('2026-12-22T06:30:00Z');
    const live = moves.map((move) => ({ ...move, quotedMs: noon - 60_000 }));
    const index = sessions.map((entry) => ({ ...entry, quotedAt: new Date(noon - 60_000).toISOString() }));
    expect(readMarket(index, live, noon)?.session).toBe('open');
  });
});

describe('gaps', () => {
  it('leaves out a share whose last trade was another day', () => {
    const halted = moves.map((move) => (move.symbol === 'TITAN.NS' ? { ...move, quotedMs: move.quotedMs - 86_400_000 } : move));
    expect(readMarket(sessions, halted, EVENING)?.movers).toHaveLength(49);
  });
  it('says how many answered when it is not all 50', () => {
    const some = readMarket(sessions, moves.slice(0, 47), EVENING)!;
    expect(marketHeadline(some)).toMatch(/^\d+ of 47 Nifty 50 companies fell$/);
  });
  it('falls back to the index when too few answered to count', () => {
    const few = readMarket(sessions, moves.slice(0, FEWEST_MOVERS - 1), EVENING)!;
    expect(few.movers).toEqual([]);
    expect(marketHeadline(few)).toBe('The Nifty 50 fell 0.38%');
  });
  it('is null when nothing answered', () => {
    expect(readMarket([], [], EVENING)).toBeNull();
    expect(marketHeadline(null)).toBe('The market today');
  });
  it('drops a batch entry without a price, a move or a time', () => {
    const good = fixture.spark['ITC.NS'];
    expect(
      parseYahooMoves({
        A: { ...good, fulldayPrice: undefined },
        B: { ...good, fulldayChangePercent: undefined },
        C: { ...good, timestamp: [] },
        D: null,
        E: good,
      }).map((move) => move.symbol)
    ).toEqual(['E']);
  });
  it('refuses an index without a level or a move', () => {
    const chart = fixture.charts['^NSEI'];
    expect(() => parseYahooIndexSession({ ...chart, meta: { ...chart.meta, regularMarketPrice: 0 } }, 'x')).toThrow();
    expect(() => parseYahooIndexSession({ ...chart, meta: { ...chart.meta, fulldayChange: undefined } }, 'x')).toThrow();
  });
});

describe('the headline', () => {
  it.each([
    [[1, 2, -1], 'open', '2 of 3 Nifty 50 companies are up'],
    [[-1, -2, 1], 'open', '2 of 3 Nifty 50 companies are down'],
    [[1, 2, -1], 'closed', '2 of 3 Nifty 50 companies rose'],
    [Array(50).fill(1), 'closed', 'All of the Nifty 50 rose'],
    [[1, -1], 'closed', 'The Nifty 50 split evenly'],
    [[1, -1], 'open', 'The Nifty 50 is evenly split'],
  ] as [number[], MarketPayload['session'], string][])('%j while %s', (changes, session, headline) => {
    expect(marketHeadline(withMovers([...changes], session))).toBe(headline);
  });
});

describe('gainers and losers', () => {
  it('never pads a list with companies that went the other way or nowhere', () => {
    const { gainers, losers } = topMovers([mover('A', 0.004), mover('B', -0.004), mover('C', -1)]);
    expect(gainers).toEqual([]);
    expect(losers.map((entry) => entry.symbol)).toEqual(['C']);
  });
});

describe('the rule', () => {
  it.each([[[-2.55, 1.22]], [[-0.1, 0.05]], [[0.4, 3.1]], [[-9.8, -0.2]], [[-1, 20]], [[0, 0]]])(
    'holds every move, and zero, for %j',
    (changes) => {
      const rule = buildMoveRule(changes)!;
      for (const change of [...changes, 0]) {
        expect(positionOnRule(rule, change)).toBeGreaterThanOrEqual(0);
        expect(positionOnRule(rule, change)).toBeLessThanOrEqual(100);
      }
      const majors = rule.marks.filter((mark) => mark.major);
      expect(majors.map((mark) => mark.value)).toContain(0);
      expect(majors.length).toBeLessThanOrEqual(11);
      expect(majors[0].at).toBe(0);
      expect(majors.at(-1)!.at).toBe(100);
    }
  );
  it('has nothing to draw without companies', () => expect(buildMoveRule([])).toBeNull());
  it('picks the company nearest the pointer', () => {
    const list = [mover('A', -2), mover('B', -0.5), mover('C', 1)];
    expect(nearestMover(list, -1.5)).toBe(0);
    expect(nearestMover(list, 0)).toBe(1);
    expect(nearestMover(list, 5)).toBe(2);
  });
});

describe('the mood', () => {
  it.each([[30, 20, 'buoyant'], [29, 21, 'steady'], [20, 30, 'soft'], [0, 0, null]] as const)(
    '%i up and %i down is %s',
    (up, down, mood) => expect(moodOf({ up, down, flat: 0, total: up + down })).toBe(mood)
  );
});

describe('names', () => {
  it('drops Limited, and capitals NSE filed by accident, but keeps initials', () => {
    expect(shortName('ASIANPAINT')).toBe('Asian Paints');
    expect(shortName('TATACONSUM')).toBe('Tata Consumer Products');
    expect(shortName('ITC')).toBe('ITC');
    expect(shortName('NTPC')).toBe('NTPC');
  });
});

describe('getMarket', () => {
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const provider = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/spark')) {
      const symbols = url.searchParams.get('symbols')!.split(',');
      return answer(Object.fromEntries(symbols.map((symbol) => [symbol, fixture.spark[symbol]])));
    }
    const symbol = decodeURIComponent(url.pathname.split('/').at(-1)!);
    return answer({ chart: { result: [fixture.charts[symbol]] } });
  });

  beforeEach(() => {
    cache.clear();
    provider.mockClear();
    vi.useFakeTimers({ toFake: ['Date'], now: EVENING });
    vi.stubGlobal('fetch', provider);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks five times, then answers from its cache', async () => {
    const first = await getMarket();
    expect(first.market?.movers).toHaveLength(50);
    expect(first.provenance.warnings).toBeUndefined();
    await getMarket();
    expect(provider).toHaveBeenCalledTimes(5);
  });

  it('reads again five minutes after the close, because the official close arrives late', async () => {
    await getMarket();
    vi.setSystemTime(EVENING + 5 * 60_000 + 1);
    await getMarket();
    expect(provider).toHaveBeenCalledTimes(10);
  });

  it('shows the last reading, and says so, when the provider goes down', async () => {
    await getMarket();
    vi.setSystemTime(EVENING + 10 * 60_000);
    vi.stubGlobal('fetch', vi.fn(async () => answer({}, 500)));
    const down = await getMarket();
    expect(down.market?.movers).toHaveLength(50);
    expect(down.market).toMatchObject({ session: 'closed', stale: true });
    expect(down.provenance.warnings?.[0]).toMatch(/Showing the last reading/);
  });

  it('has nothing to show, and does not hammer, when the provider was never up', async () => {
    const failing = vi.fn(async () => answer({}, 500));
    vi.stubGlobal('fetch', failing);
    expect((await getMarket()).market).toBeNull();
    const asked = failing.mock.calls.length;
    await getMarket();
    expect(failing.mock.calls.length).toBe(asked);
  });
});
