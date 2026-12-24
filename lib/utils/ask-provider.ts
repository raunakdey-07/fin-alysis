import { parseRetryAfter, RateLimited } from '@/lib/errors';
import { fetchText } from '@/lib/utils/fetch-with-timeout';

export type Provider = 'yahoo' | 'screener' | 'google-news';

/** How long to leave a provider alone when it refuses without saying for how long. */
const DEFAULT_PAUSE_MS = 60_000;
/** "Retry-After: 0" still means this request was one too many. */
const SHORTEST_PAUSE_MS = 5_000;

/**
 * Google News refuses single searches and answers the next one, so it is paused
 * after two refusals in a row, or as soon as it says how long to wait.
 */
const REFUSALS_BEFORE_PAUSE: Record<Provider, number> = { yahoo: 1, screener: 1, 'google-news': 2 };

const pausedUntil = new Map<Provider, number>();
const refusedInARow = new Map<Provider, number>();

/** Milliseconds left before this server may ask the provider again, or 0. */
export function pauseLeft(provider: Provider, now = Date.now()): number {
  return Math.max(0, (pausedUntil.get(provider) ?? 0) - now);
}

/** Google News answers 503, not 429, when it has had enough of an address. */
const refuses = (provider: Provider, status: number) =>
  status === 429 || (provider === 'google-news' && status === 503);

/**
 * One request to a provider, unless it has just refused one.
 *
 * A refusal is about this server, not about the company asked for. So the first
 * one pauses every request to that provider for as long as it asked, and until
 * then the caller goes straight to its stored copy. Asking anyway is what turns
 * a minute's refusal into a longer block.
 */
export async function askProvider(
  provider: Provider,
  url: string,
  init: RequestInit,
  timeoutMs: number
): ReturnType<typeof fetchText> {
  const left = pauseLeft(provider);
  if (left > 0) throw new RateLimited(left);

  const response = await fetchText(url, init, timeoutMs);
  if (!refuses(provider, response.status)) {
    refusedInARow.delete(provider);
    return response;
  }

  const refusals = (refusedInARow.get(provider) ?? 0) + 1;
  refusedInARow.set(provider, refusals);
  const asked = parseRetryAfter(response.headers['retry-after']);
  const pause = Math.max(asked ?? DEFAULT_PAUSE_MS, SHORTEST_PAUSE_MS);
  if (asked !== null || refusals >= REFUSALS_BEFORE_PAUSE[provider]) {
    pausedUntil.set(provider, Math.max(pausedUntil.get(provider) ?? 0, Date.now() + pause));
  }
  throw new RateLimited(pause);
}

/** For tests, which share this module between cases. */
export function forgetPauses(): void {
  pausedUntil.clear();
  refusedInARow.clear();
}
