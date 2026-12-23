/**
 * The market page, checked against a real session: Yahoo Finance's answers after
 * the close on 22 Dec 2026, when NSE published 15 up, 34 down and 1 unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import nifty50 from '@/data/nifty50.json';
import stocks from '@/data/stocks.json';
import cache from '@/lib/cache';
import { parseSensexClose } from '@/lib/bse';
import {
  batches,
  BATCH_SIZE,
  FEWEST_MOVERS,
  getMarket,
  readMarket,
  shortName,
  withOfficialClose,
} from '@/lib/market';
import {
  breadthOf,
  buildMoveRule,
  indexNotes,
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
/** The top of BSE's file for the same session. */
const BSE_FILE = [
  'IndexCode,IndexID,IndexName,PreviousClose,OpenPrice,HighPrice,LowPrice,ClosePrice,52weeksHigh,52weeksLow,Filler1,Filler2,Filler3,Filler4',
  '1,SENSEX,BSE SENSEX,83277.82,83191.16,83375.72,82152.71,82831.56,85883.50,71292.88,,,,',
  '2,BSE100,BSE 100,27014.18,26975.37,27020.17,26629.93,26866.12,27621.72,23249.92,,,,',
].join('\r\n');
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

describe('the official close of the Sensex', () => {
  const sensex = sessions[1];

  it('is read from the file BSE publishes', () => {
    expect(parseSensexClose(BSE_FILE)).toEqual({ close: 82831.56, previousClose: 83277.82 });
    expect(parseSensexClose('<html>The Page you are looking for has been moved</html>')).toBeNull();
    expect(parseSensexClose('')).toBeNull();
  });
  it('replaces the last traded level, the move and the end of the line', () => {
    expect(sensex.level).toBe(82756.25);
    const settled = withOfficialClose(sensex, parseSensexClose(BSE_FILE));
    expect(settled).toMatchObject({ level: 82831.56, previousClose: 83277.82, official: true });
    expect(settled.change).toBeCloseTo(-446.26, 2);
    expect(settled.changePercent).toBeCloseTo(-0.54, 2);
    expect(settled.line.at(-1)![1]).toBe(82831.56);
    expect(settled.line).toHaveLength(sensex.line.length);
  });
  it('is ignored when it cannot belong to the same session', () => {
    expect(withOfficialClose(sensex, { close: 8283.16, previousClose: 8327.78 })).toBe(sensex);
  });
});

describe('what the page says about the two indices', () => {
  // As read on 23 Dec 2026 at 10:57 IST, when Google showed the Sensex at 10:56.
  const at = (session: MarketPayload['session'], nifty: string, sensex: string, official = false): MarketPayload => ({
    ...market,
    session,
    quotedAt: nifty,
    indices: [
      { ...market.indices[0], quotedAt: nifty, official: session === 'closed' },
      { ...market.indices[1], quotedAt: sensex, official },
    ],
  });

  it('gives the time of an index that is behind', () => {
    expect(indexNotes(at('open', '2026-12-23T05:27:45Z', '2026-12-23T05:12:44Z'))).toEqual([
      'Sensex: as of 10:42 IST, 15 minutes behind the other prices.',
    ]);
  });
  it('says nothing when both are from the same moment', () => {
    expect(indexNotes(at('open', '2026-12-23T05:27:45Z', '2026-12-23T05:27:10Z'))).toEqual([]);
  });
  it('names the day when an index has not started its session', () => {
    expect(indexNotes(at('open', '2026-12-23T03:50:00Z', '2026-12-22T10:12:27Z', true))).toEqual([
      'Sensex: still the close of 22 Dec 2026.',
    ]);
  });
  it('says when a level is not the official close yet', () => {
    expect(indexNotes(at('closed', '2026-12-22T10:11:11Z', '2026-12-22T10:12:27Z'))).toEqual([
      'Sensex: last traded level. The official close can differ slightly.',
    ]);
    expect(indexNotes(at('closed', '2026-12-22T10:11:11Z', '2026-12-22T10:12:27Z', true))).toEqual([]);
  });
  it('counts the Nifty 50 as settled only after the closing auction', () => {
    expect(market.indices[0].official).toBe(true);
    const early = sessions.map((entry) => ({ ...entry, quotedAt: '2026-12-22T10:01:00.000Z' }));
    expect(readMarket(early, [], Date.parse('2026-12-22T10:02:00Z'))!.indices[0].official).toBe(false);
  });
});

describe('getMarket', () => {
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  let bse: () => Response;
  const provider = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === 'www.bseindia.com') return bse();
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
    bse = () => new Response(BSE_FILE);
    vi.useFakeTimers({ toFake: ['Date'], now: EVENING });
    vi.stubGlobal('fetch', provider);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const askedBse = () => provider.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('bseindia'));

  it('shows the official close of the Sensex after the session', async () => {
    const { market: read, provenance } = await getMarket();
    expect(read?.indices[1]).toMatchObject({ level: 82831.56, official: true });
    expect(askedBse()).toEqual(['https://www.bseindia.com/bsedata/Index_Bhavcopy/INDEXSummary_22122026.csv']);
    expect(provenance.warnings).toBeUndefined();
  });

  it.each([
    ['has not published it yet', () => new Response('moved', { status: 404 })],
    ['refuses', () => new Response('denied', { status: 403 })],
    ['answers with a page', () => new Response('<html></html>')],
  ])('keeps the last traded level when BSE %s, and asks again after ten minutes', async (_, reply) => {
    bse = reply;
    const first = await getMarket();
    expect(first.market?.indices[1]).toMatchObject({ level: 82756.25, official: false });
    expect(first.provenance.warnings).toBeUndefined();
    vi.setSystemTime(EVENING + 5 * 60_000 + 1);
    await getMarket();
    expect(askedBse()).toHaveLength(1);
    bse = () => new Response(BSE_FILE);
    vi.setSystemTime(EVENING + 10 * 60_000 + 2);
    expect((await getMarket()).market?.indices[1].level).toBe(82831.56);
  });

  it('does not ask BSE before the closing auction is over', async () => {
    vi.setSystemTime(Date.parse('2026-12-22T10:05:00Z'));
    await getMarket();
    expect(askedBse()).toEqual([]);
  });

  it('asks six times, then answers from its cache', async () => {
    const first = await getMarket();
    expect(first.market?.movers).toHaveLength(50);
    expect(first.provenance.warnings).toBeUndefined();
    await getMarket();
    expect(provider).toHaveBeenCalledTimes(6);
  });

  it('reads again five minutes after the close, because the official close arrives late', async () => {
    await getMarket();
    vi.setSystemTime(EVENING + 5 * 60_000 + 1);
    await getMarket();
    // The close itself is kept: five prices again, and no second file.
    expect(provider).toHaveBeenCalledTimes(11);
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
