/**
 * Display formatting.
 *
 * Two rules: financial values are grouped the way an Indian reader expects,
 * and every timestamp is rendered in the exchange's own timezone rather than
 * the reader's, so "15:30 IST" always means 15:30 IST.
 */

const EXCHANGE_TIMEZONE = 'Asia/Kolkata';

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: EXCHANGE_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: EXCHANGE_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export function formatExchangeDateTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${dateTimeFormatter.format(parsed)} IST`;
}

export function formatExchangeDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return dateFormatter.format(parsed);
}

/** Only the time, as in "10:42 IST", where the date is already on the page. */
export function formatExchangeTime(iso: string | null | undefined): string | null {
  return formatExchangeDateTime(iso)?.split(', ').at(-1) ?? null;
}

/** Compact duration used in "retrieved 4 minutes ago". */
export function formatDuration(ms: number): string {
  if (ms < 60_000) return 'moments';

  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`;

  const days = Math.floor(hours / 24);
  if (days <= 45) return `${days} day${days === 1 ? '' : 's'}`;

  return `${Math.floor(days / 30)} months`;
}

export type FreshnessTone = 'live' | 'recent' | 'stale' | 'unknown';

export interface FreshnessDescription {
  /** The headline the reader needs. */
  label: string;
  /** Secondary line explaining where it came from. */
  detail: string;
  tone: FreshnessTone;
}

/**
 * A quote the exchange recorded more than this long ago is the previous
 * session's close, not a live price. Over a weekend the gap is days, and the
 * page must say so rather than showing a teal "live" treatment. This is only
 * the fallback for when the time of the read is unknown; `isQuoteFromOpenSession`
 * decides otherwise.
 */
const LIVE_QUOTE_MAX_AGE_MS = 20 * 60 * 60 * 1000;

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
/** NSE's normal session runs 09:15 to 15:30 IST on weekdays. */
const SESSION_OPEN_MS = (9 * 60 + 15) * 60_000;
const SESSION_CLOSE_MS = (15 * 60 + 30) * 60_000;

/**
 * True when `nowMs` falls inside an NSE session and the quote was recorded
 * during that same session, so it is a live price rather than a close.
 *
 * Age alone cannot tell. On a weekday evening the day's close is three hours
 * old, and before the open the previous close is under eighteen, yet neither
 * is live. Holidays are not known here, but on one the provider's quote
 * predates that day's open, so it still reads as the last close.
 */
export function isQuoteFromOpenSession(quotedMs: number, nowMs: number): boolean {
  if (!Number.isFinite(quotedMs) || !Number.isFinite(nowMs)) return false;
  const day = Math.floor((nowMs + IST_OFFSET_MS) / DAY_MS);
  // Day 0 (1 Jan 1970) was a Thursday; 0 = Sunday, 6 = Saturday.
  const weekday = (day + 4) % 7;
  if (weekday === 0 || weekday === 6) return false;
  const midnight = day * DAY_MS - IST_OFFSET_MS;
  const open = midnight + SESSION_OPEN_MS;
  const close = midnight + SESSION_CLOSE_MS;
  return nowMs >= open && nowMs <= close && quotedMs >= open;
}

/** The post-close session ends at 16:00 IST. After it, no price changes until morning. */
const LAST_PRICE_MS = 16 * 60 * 60_000;

/**
 * How long until prices start or stop moving: whether NSE prices can change at
 * `nowMs`, and when that next stops being true. Holidays are not known here, so
 * one counts as a trading day, which only means asking more often.
 */
export function priceClock(nowMs: number): { moving: boolean; changesInMs: number } {
  const local = nowMs + IST_OFFSET_MS;
  const weekday = (Math.floor(local / DAY_MS) + 4) % 7;
  const time = local % DAY_MS;
  if (weekday === 0 || weekday === 6) return { moving: false, changesInMs: DAY_MS - time };
  if (time < SESSION_OPEN_MS) return { moving: false, changesInMs: SESSION_OPEN_MS - time };
  if (time < LAST_PRICE_MS) return { moving: true, changesInMs: LAST_PRICE_MS - time };
  return { moving: false, changesInMs: DAY_MS - time };
}

/**
 * Describe how current a price is.
 *
 * Two independent facts are combined. `freshness.kind` says how the value
 * reached us. The quote timestamp says when it was true. A value fetched live
 * on a weekend, a holiday or after the close is still a close, so whether the
 * market was trading when we answered decides the wording, not how we got it.
 */
export function describePriceFreshness(params: {
  quotedAt: string | null;
  fetchedAt: string;
  freshness: { kind: 'live' | 'cached' | 'daily-close' | 'stale-cache'; ageMs: number | null };
}): FreshnessDescription {
  const { quotedAt, fetchedAt, freshness } = params;
  const quoteTime = formatExchangeDateTime(quotedAt);
  const fetchTime = formatExchangeDateTime(fetchedAt);

  const previousCloseWording = () => ({
    label: quoteTime ? `Last recorded price, as of ${quoteTime}` : 'Last recorded price',
    detail:
      'The exchange has not traded since this price, so it is the most recent close rather than a live quote.',
    tone: 'recent' as const,
  });

  /**
   * Whether the quote is a close rather than a live price, judged at the moment
   * the server answered. That moment is derived from the ages the server sent,
   * not read from the reader's clock, so the server and the browser render the
   * same words.
   */
  const quotedMs = quotedAt ? Date.parse(quotedAt) : NaN;
  const isClose = (answeredMs: number): boolean => {
    if (Number.isFinite(quotedMs) && Number.isFinite(answeredMs)) {
      return !isQuoteFromOpenSession(quotedMs, answeredMs);
    }
    return freshness.ageMs !== null && freshness.ageMs > LIVE_QUOTE_MAX_AGE_MS;
  };

  switch (freshness.kind) {
    case 'live':
      if (!quoteTime) {
        return {
          label: `Fetched at ${fetchTime ?? 'an unrecorded time'}`,
          detail: 'The provider did not report a quote time for this price.',
          tone: 'recent',
        };
      }
      // For a live read, ageMs is how long before the answer the quote was recorded.
      if (isClose(freshness.ageMs === null ? NaN : quotedMs + freshness.ageMs)) {
        return previousCloseWording();
      }
      return { label: `Accurate as of ${quoteTime}`, detail: 'Live quote from the exchange.', tone: 'live' };

    case 'cached': {
      const age = formatDuration(freshness.ageMs ?? 0);
      // For a cached value, ageMs is how long ago the cache filled, not when the
      // price was true. A quote cached seconds ago can still be Friday's close on
      // a Sunday, so the quote's own timestamp decides, just as it does for 'live'.
      // The cache filled when the quote was fetched, so the answer came ageMs later.
      const fetchedMs = Date.parse(fetchedAt);
      if (isClose(freshness.ageMs === null ? NaN : fetchedMs + freshness.ageMs)) {
        return previousCloseWording();
      }
      return {
        label: quoteTime ? `Accurate as of ${quoteTime}` : `Retrieved at ${fetchTime ?? 'an unrecorded time'}`,
        detail: `Live quote, retrieved ${age} ago.`,
        tone: 'recent',
      };
    }

    case 'daily-close': {
      const closeDate = formatExchangeDate(quotedAt);
      return {
        label: closeDate ? `Last close: ${closeDate}` : 'Last close, date unrecorded',
        detail: 'End-of-day close from the scheduled snapshot. This is not a live price.',
        tone: 'stale',
      };
    }

    case 'stale-cache': {
      const age = formatDuration(freshness.ageMs ?? 0);
      return {
        label: quoteTime ? `Last known price, as of ${quoteTime}` : 'Last known price',
        detail: `Live pricing is unavailable. This is the last price retrieved, ${age} ago.`,
        tone: 'stale',
      };
    }

    default:
      return {
        label: 'Freshness unknown',
        detail: 'This price could not be traced to a specific time.',
        tone: 'unknown',
      };
  }
}

const BARE = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const COMPACT = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Renders a nullable financial value, never substituting a zero for absence. */
/**
 * A rupee amount.
 *
 * Carries its own symbol. A row labelled "Book value" showing 418.00, next to
 * a price of 1,190.50, leaves the reader guessing which number is money in
 * rupees and which is a ratio.
 */
export function formatRupees(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  // The sign goes outside the currency: −₹4.09, not ₹-4.09.
  return `${value < 0 ? '−' : ''}₹${BARE.format(Math.abs(value))}`;
}

/** A true minus sign, as every signed figure on the page has. */
function withMinus(value: number): string {
  return BARE.format(value).replace('-', '−');
}

/** A ratio such as ROE, carrying its own unit so the value is never read bare. */
export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${withMinus(value)}%`;
}

/** An index level: grouped like money, but it is points, so no rupee sign. */
export function formatLevel(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return BARE.format(value);
}

export function formatSignedLevel(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${BARE.format(Math.abs(value))}`;
}

export function formatSignedPercent(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${compact ? COMPACT.format(Math.abs(value)) : BARE.format(Math.abs(value))}%`;
}

export function formatMultiple(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${withMinus(value)}x`;
}

/** Human-readable relative time for article lists, in the reader's locale. */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return '';

  const diffMs = now - parsed;
  if (diffMs < 0) return 'just now';

  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;

  return formatExchangeDate(iso) ?? '';
}
