import type { Provenance } from '@/types';
import { getSensexClose, type IndexClose } from '@/lib/bse';
import cache from '@/lib/cache';
import nifty50 from '@/data/nifty50.json';
import { describeOutage, logDetail } from '@/lib/errors';
import { isQuoteFromOpenSession } from '@/lib/format';
import { increment } from '@/lib/observability/metrics';
import '@/lib/observability/definitions';
import { getSymbolEntry } from '@/lib/symbol-resolver';
import {
  fetchYahooIndexSession,
  fetchYahooMoves,
  type YahooIndexSession,
  type YahooMove,
} from '@/lib/yahoo';
import { INDEX_SIZE, type IndexReading, type MarketPayload, type Mover } from './summary';

/**
 * The state of the market: the two headline indices, and every Nifty 50 company.
 *
 * "Gainers" and "losers" are among the Nifty 50, not all of NSE. A whole-market
 * list is mostly tiny companies on their circuit limit, which says nothing
 * about the market, and would cost over a hundred requests to build.
 */
export const INDICES = [
  { symbol: '^NSEI', name: 'Nifty 50', exchange: 'NSE' },
  { symbol: '^BSESN', name: 'Sensex', exchange: 'BSE' },
] as const;

/** While trading, a minute. */
const OPEN_TTL_MS = 60 * 1000;
/**
 * After the close, five minutes rather than until morning: exchanges publish
 * the official close some minutes after 15:30, and the first number is replaced.
 */
const CLOSED_TTL_MS = 5 * 60 * 1000;
/** A failed read is remembered briefly, so an outage is not hammered. */
const FAILED_TTL_MS = 30 * 1000;
/** How long an old reading may stand in while the provider is down. */
const STALE_TTL_MS = 24 * 60 * 60 * 1000;

/** Yahoo refuses more than 20 symbols in one request. */
export const BATCH_SIZE = 20;
/** Fewer than this and "34 of 41" describes who answered, not the market. */
export const FEWEST_MOVERS = 45;

const CACHE_KEY = 'market_v1';

export function batches<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < items.length; start += size) out.push(items.slice(start, start + size));
  return out;
}

/**
 * A company's name as a headline would write it. NSE files a few names in
 * capitals ("TATA CONSUMER PRODUCTS LIMITED"); short words are left alone,
 * since those are initials more often than not.
 */
export function shortName(ticker: string): string {
  const name = (getSymbolEntry(ticker)?.name ?? ticker).replace(/\s+(limited|ltd\.?)\s*$/i, '');
  if (!name.includes(' ') || name !== name.toUpperCase()) return name;
  return name.replace(/[A-Z]{4,}/g, (word) => word[0] + word.slice(1).toLowerCase());
}

const IST_OFFSET_MS = 330 * 60_000;
const exchangeDay = (ms: number) => Math.floor((ms + IST_OFFSET_MS) / 86_400_000);
/** The closing auction ends at 15:40 IST. A level recorded after it is the close. */
const AUCTION_END_MS = (15 * 60 + 40) * 60_000;
const timeOfDay = (ms: number) => (ms + IST_OFFSET_MS) % 86_400_000;
/** Further than this from the last traded level, and the two are not one session. */
const MOST_AUCTION_MOVE = 0.05;

/** The Sensex with BSE's official close in place of its last traded level. */
export function withOfficialClose(session: YahooIndexSession, official: IndexClose | null): YahooIndexSession {
  if (!official || Math.abs(official.close / session.level - 1) > MOST_AUCTION_MOVE) return session;
  const { close, previousClose } = official;
  const change = close - previousClose;
  return {
    ...session,
    level: close,
    change,
    changePercent: (change / previousClose) * 100,
    previousClose,
    line: session.line.map((point, at) => (at === session.line.length - 1 ? [point[0], close] : point)),
    official: true,
  };
}

/**
 * Turn the provider's answers into one reading.
 *
 * A company whose last trade was on an earlier day than the newest one (a
 * suspended share) is left out, because its move belongs to another session.
 */
export function readMarket(
  sessions: YahooIndexSession[],
  moves: YahooMove[],
  now: number
): MarketPayload | null {
  const indices: IndexReading[] = INDICES.flatMap((index) => {
    const session = sessions.find((entry) => entry.symbol === index.symbol);
    if (!session) return [];
    // Yahoo Finance takes the auction's result for the Nifty 50, not for the Sensex.
    const settled =
      index.exchange === 'NSE' &&
      session.quotedAt !== null &&
      timeOfDay(Date.parse(session.quotedAt)) >= AUCTION_END_MS;
    return [{ ...index, ...session, official: session.official ?? settled }];
  });

  const latestDay = Math.max(
    ...moves.map((move) => exchangeDay(move.quotedMs)),
    ...indices.map((index) => (index.quotedAt ? exchangeDay(Date.parse(index.quotedAt)) : 0)),
    0
  );
  const movers: Mover[] = moves
    .filter((move) => exchangeDay(move.quotedMs) === latestDay)
    .map((move) => {
      const symbol = move.symbol.replace(/\.NS$/i, '');
      return { symbol, name: shortName(symbol), price: move.price, changePercent: move.changePercent };
    })
    .sort((a, b) => a.changePercent - b.changePercent);

  if (indices.length === 0 && movers.length < FEWEST_MOVERS) return null;

  const quotedMs = Math.max(
    ...indices.map((index) => (index.quotedAt ? Date.parse(index.quotedAt) : 0)),
    ...moves.map((move) => move.quotedMs),
    0
  );

  return {
    session: isQuoteFromOpenSession(quotedMs, now) ? 'open' : 'closed',
    quotedAt: quotedMs > 0 ? new Date(quotedMs).toISOString() : null,
    indices,
    movers: movers.length >= FEWEST_MOVERS ? movers : [],
  };
}

export interface MarketResult {
  market: MarketPayload | null;
  provenance: Provenance;
}

interface CachedMarket {
  market: MarketPayload | null;
  warnings: string[];
}

/** Replace the Sensex's last traded level once its session, auction included, is over. */
async function settleSensex(session: YahooIndexSession, now: number): Promise<YahooIndexSession> {
  const quotedMs = session.quotedAt ? Date.parse(session.quotedAt) : NaN;
  if (session.symbol !== '^BSESN' || !Number.isFinite(quotedMs)) return session;
  const over = exchangeDay(quotedMs) < exchangeDay(now) || timeOfDay(now) >= AUCTION_END_MS;
  return over ? withOfficialClose(session, await getSensexClose(quotedMs)) : session;
}

async function fetchMarket(): Promise<CachedMarket> {
  const symbols = nifty50.symbols.map((symbol) => `${symbol}.NS`);
  const [sessions, moves] = await Promise.all([
    Promise.allSettled(INDICES.map((index) => fetchYahooIndexSession(index.symbol))),
    Promise.allSettled(batches(symbols, BATCH_SIZE).map((batch) => fetchYahooMoves(batch))),
  ]);

  const failures = [...sessions, ...moves].flatMap((entry) =>
    entry.status === 'rejected' ? [entry.reason as unknown] : []
  );
  failures.forEach((reason) => console.warn(logDetail('market', reason)));
  increment('finalysis_upstream_requests_total', {
    provider: 'market',
    result: failures.length === 0 ? 'success' : 'error',
  });

  const now = Date.now();
  const market = readMarket(
    await Promise.all(
      sessions.flatMap((entry) => (entry.status === 'fulfilled' ? [settleSensex(entry.value, now)] : []))
    ),
    moves.flatMap((entry) => (entry.status === 'fulfilled' ? entry.value : [])),
    now
  );

  const warnings: string[] = [];
  if (failures.length > 0) warnings.push(describeOutage('market', failures[0]));
  else if (market && market.movers.length > 0 && market.movers.length < INDEX_SIZE) {
    warnings.push(`${INDEX_SIZE - market.movers.length} of the Nifty 50 had no move for this session.`);
  }
  return { market, warnings };
}

/** The market as last read, and how that reading was obtained. */
export async function getMarket(): Promise<MarketResult> {
  const provenance = (entry: CachedMarket, cacheHit: boolean, extra: string[] = []): Provenance => {
    const warnings = [...extra, ...entry.warnings];
    return {
      source: 'Yahoo Finance',
      cacheTTL: '1m',
      cacheHit,
      lastUpdated: entry.market?.quotedAt ?? null,
      confidenceLevel: !entry.market ? 'unavailable' : warnings.length > 0 ? 'low' : 'high',
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  };

  const cached = cache.getEntry<CachedMarket>(CACHE_KEY);
  increment('finalysis_cache_events_total', { cache: 'market', event: cached ? 'hit' : 'miss' });
  if (cached) return { market: cached.data.market, provenance: provenance(cached.data, true) };

  const stale = cache.getStale<CachedMarket>(CACHE_KEY);
  const fresh = await cache.dedupe(CACHE_KEY, fetchMarket);

  if (!fresh.market && stale?.data.market) {
    // Whether the market is trading now is not known, so the page must not say.
    const kept: CachedMarket = {
      market: { ...stale.data.market, session: 'closed', stale: true },
      warnings: [`${fresh.warnings[0] ?? 'Market figures are unavailable.'} Showing the last reading.`],
    };
    increment('finalysis_cache_events_total', { cache: 'market', event: 'stale_fallback' });
    cache.set(CACHE_KEY, kept, FAILED_TTL_MS, { staleTtl: STALE_TTL_MS });
    return { market: kept.market, provenance: provenance(kept, true) };
  }

  const ttl = !fresh.market ? FAILED_TTL_MS : fresh.market.session === 'open' ? OPEN_TTL_MS : CLOSED_TTL_MS;
  cache.set(CACHE_KEY, fresh, ttl, { staleTtl: STALE_TTL_MS });
  return { market: fresh.market, provenance: provenance(fresh, false) };
}
