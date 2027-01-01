import cache from '@/lib/cache';
import { Provenance, StockFundamentals } from '@/types';
import { describeOutage, hasNoRecord, logDetail } from '@/lib/errors';
import { askProvider } from '@/lib/utils/ask-provider';
import { sharedAcrossServers } from '@/lib/cache/shared';
import { isValidFundamentals } from './validate';
import { getSymbolEntry } from '@/lib/symbol-resolver';
import { increment } from '@/lib/observability/metrics';
import '@/lib/observability/definitions';

/**
 * Screener.in publishes a small, fixed set of "top ratio" rows per company.
 * Anything it cannot express (a loss-making P/E, an ROE on negative equity) is
 * rendered as an EMPTY <span class="number"></span> rather than a sentinel.
 * Every extraction below is therefore scoped to a single row so that an empty
 * value reports "unavailable" instead of borrowing the neighbouring metric.
 */

/** Figures change once a quarter, so one reading a day is plenty for all servers. */
const SHARED_TTL_S = 24 * 60 * 60;
// How long one server answers from its own memory before asking the cache all
// servers share, which reads Screener.in again after a day.
const FUNDAMENTALS_TTL_MS = 6 * 60 * 60 * 1000;
// A stored reading past its day is being replaced as it is answered, so it is
// held only long enough for that.
const BEING_REPLACED_TTL_MS = 10 * 1000;
// If Screener.in stops answering, an old reading beats none.
const FUNDAMENTALS_STALE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Standalone figures kept only because a group's consolidated page could not
// be read are held briefly, so the next visit after a few hours tries again
// instead of showing the parent alone for a month.
const CONSOLIDATED_RETRY_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

/**
 * A courtesy brake on the one provider we scrape.
 *
 * The shared cache and the per-symbol single-flight mean a company costs one
 * reading a day at most. That still leaves no ceiling on what an empty cache
 * plus a spread of client addresses can produce, and a burst is what gets an
 * address refused outright. Two requests at a time with a small gap between
 * starts is slower than the theoretical maximum and never close to the
 * threshold that triggers a block.
 *
 * Per instance, like the rest of the cache, so it is a floor on politeness
 * rather than a global limit. It exists so that a burst degrades into a queue
 * instead of a refusal.
 */
const MAX_CONCURRENT = 2;
const MIN_GAP_MS = 150;

let active = 0;
let lastStartedAt = 0;
const waiting: (() => void)[] = [];

/**
 * Run `task` holding one of MAX_CONCURRENT provider slots.
 *
 * A finishing task hands its slot straight to the next waiter instead of
 * releasing it, so `active` never dips below the limit in between and a new
 * caller cannot slip into the gap. Exported for tests.
 */
export async function withProviderSlot<T>(task: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    active += 1;
  }

  try {
    // Capped at the gap itself: if the clock steps backwards, the last start
    // looks like it is in the future, and an uncapped wait would hold every
    // request for as long as the clock moved.
    const wait = Math.min(MIN_GAP_MS, MIN_GAP_MS - (Date.now() - lastStartedAt));
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastStartedAt = Date.now();
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      active -= 1;
    }
  }
}

const NUMBER_CLEAN = /[,\s₹%]/g;
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
};

export function parseNumber(value: string | number | undefined | null): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;

  const cleaned = value.replace(NUMBER_CLEAN, '').trim();
  if (!cleaned) return null;

  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body: string) => {
    const key = body.toLowerCase();
    if (ENTITIES[key]) return ENTITIES[key];

    const numeric = /^#x?([0-9a-f]+)$/.exec(key);
    if (numeric) {
      const code = Number.parseInt(numeric[1], key.startsWith('#x') ? 16 : 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
    }
    return match;
  });
}

/** Visible text of a fragment: tags removed, entities resolved, whitespace collapsed. */
function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * Inner HTML of the first <span> whose class attribute contains `className` as
 * a whole token. Matching on tokens keeps `class="name-wrapper"` from being
 * mistaken for `class="name"`.
 *
 * Assumes the target span does not nest, which holds for screener.in: the name
 * and number spans are siblings inside a value wrapper, never nested in one
 * another. The first close tag therefore ends the span we asked for.
 */
function spanHtml(fragment: string, className: string): string | null {
  const openPattern = /<span\b([^>]*)>/gi;
  let open: RegExpExecArray | null;

  while ((open = openPattern.exec(fragment)) !== null) {
    const classAttr = open[1].match(/class\s*=\s*["']([^"']*)["']/i);
    if (!classAttr) continue;
    if (!classAttr[1].split(/\s+/).includes(className)) continue;

    const closeIndex = fragment.indexOf('</span>', open.index);
    if (closeIndex === -1) return null;
    return fragment.slice(open.index + open[0].length, closeIndex);
  }

  return null;
}

/** Rows are `<li>` elements. Splitting on the opening tag keeps each match row-scoped. */
function splitRows(html: string): string[] {
  return html.split(/<li\b/i).slice(1);
}

function sectionHtml(html: string, sectionId: string): string | null {
  const match = html.match(
    new RegExp(`<section[^>]*\\bid\\s*=\\s*["']${sectionId}["'][\\s\\S]*?<\\/section>`, 'i')
  );
  return match ? match[0] : null;
}

/**
 * Read one top-ratio row by its exact visible label.
 * Returns null when the row is absent AND when the row is present but empty;
 * the two cases are both "this provider gave us no number for it".
 */
export function extractMetric(html: string, label: string): number | null {
  const target = textOf(label).toLowerCase();

  for (const row of splitRows(html)) {
    const nameHtml = spanHtml(row, 'name');
    if (nameHtml === null) continue;
    if (textOf(nameHtml).toLowerCase() !== target) continue;

    const numberHtml = spanHtml(row, 'number');
    if (numberHtml === null) return null;

    return parseNumber(textOf(numberHtml));
  }

  return null;
}

/**
 * Screener.in renders two <h1> elements (mobile and desktop) that both wrap a
 * logo <span> and the company name. Stripping tags and collapsing whitespace
 * leaves the name.
 */
export function extractCompanyName(html: string): string | null {
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (!heading) return null;

  const name = textOf(heading[1]);
  return name.length >= 2 ? name : null;
}

/** Text of the classification link with exactly this title, e.g. "Industry". */
function classificationLink(html: string, title: string): string | null {
  const anchor = html.match(new RegExp(`<a\\b[^>]*\\btitle\\s*=\\s*["']${title}["'][^>]*>([\\s\\S]*?)<\\/a>`, 'i'));
  if (!anchor) return null;
  const text = textOf(anchor[1]);
  return text.length >= 2 ? text : null;
}

/**
 * The broadest classification the page links to.
 *
 * Screener.in used to link a "Sector" (e.g. "Information Technology"). By
 * December 2026 its pages carried only "Broad Industry" ("IT - Software") and
 * "Industry", so this fell to null for every company and every score used the
 * general market bands. Each title is matched exactly, so "Broad Sector" never
 * matches "Sector".
 */
export function extractSector(html: string): string | null {
  return (
    classificationLink(html, 'Sector') ??
    classificationLink(html, 'Broad Sector') ??
    classificationLink(html, 'Broad Industry')
  );
}

/**
 * Put the bundled stock list's classification on a reading.
 *
 * The list classifies every covered company into one of a dozen sectors,
 * maintained with the list itself, so the bands no longer depend on how a
 * provider's page happens to label things. Screener.in's own classification
 * is kept for a company the list files under "Other" or does not cover. The
 * list's industry fills in only when the page gave none: it is the same NSE
 * industry name, and it decides the bands where a sector is too coarse (#26).
 */
export function withListedSector(fundamentals: StockFundamentals): StockFundamentals {
  const entry = getSymbolEntry(fundamentals.symbol);
  const sector = entry?.sector && entry.sector !== 'Other' ? entry.sector : fundamentals.sector;
  const industry = fundamentals.industry || entry?.industry || null;
  if (sector === fundamentals.sector && industry === fundamentals.industry) return fundamentals;
  return { ...fundamentals, sector, industry };
}

export function extractIndustry(html: string): string | null {
  const anchor = html.match(/<a\b[^>]*\btitle\s*=\s*["']Industry["'][^>]*>([\s\S]*?)<\/a>/i);
  if (!anchor) return null;

  const industry = textOf(anchor[1]);
  return industry.length >= 2 ? industry : null;
}

const DATE_KEY = /data-date-key\s*=\s*["']([0-9]{4}-[0-9]{2}-[0-9]{2})["']/i;

/** Header cells of a section's first table, with each column's date key. */
function tableHeadings(section: string): { text: string; dateKey: string | null }[] {
  const header = section.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i)?.[1] ?? '';
  return Array.from(header.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)).map((cell) => ({
    text: textOf(cell[2]),
    dateKey: cell[1].match(DATE_KEY)?.[1] ?? null,
  }));
}

/**
 * Most recent populated annual cell in a labelled row of a financial table,
 * with the date of the column it came from.
 *
 * Annual columns run oldest to newest. The trailing twelve-month column is
 * skipped and blank annual cells are tolerated. The column's date is returned
 * with the value so the reporting date shown beside a figure describes the
 * same year as the figure, even when the latest year is blank or the TTM
 * column carries a date of its own.
 */
function latestAnnualCell(
  html: string,
  sectionId: string,
  label: string
): { value: number; dateKey: string | null } | null {
  const section = sectionHtml(html, sectionId);
  if (!section) return null;
  const headings = tableHeadings(section);
  const trailingIndex = headings.findIndex((heading) => heading.text.toUpperCase() === 'TTM');

  for (const row of section.split(/<tr\b/i).slice(1)) {
    // Capture each cell's inner content rather than splitting on the tag, which
    // would leave attribute text behind.
    const cells = Array.from(row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)).map((cell) => cell[1]);
    if (cells.length < 2) continue;
    if (textOf(cells[0]).toLowerCase() !== label.toLowerCase()) continue;

    for (let index = cells.length - 1; index >= 1; index -= 1) {
      if (index === trailingIndex) continue;
      const value = parseNumber(textOf(cells[index]));
      if (value !== null) return { value, dateKey: headings[index]?.dateKey ?? null };
    }
    return null;
  }

  return null;
}

/** Latest completed fiscal year EPS, in rupees per share. */
export function extractAnnualEps(html: string): number | null {
  return latestAnnualCell(html, 'profit-loss', 'EPS in Rs')?.value ?? null;
}

/**
 * Reporting date of the annual figures, as YYYY-MM-DD.
 *
 * This is the date of the column the annual EPS was read from, so the date and
 * the EPS always describe the same year. Without an EPS row it falls back to
 * the latest dated annual column, never the TTM column.
 */
export function extractPeriodEnd(html: string): string | null {
  const eps = latestAnnualCell(html, 'profit-loss', 'EPS in Rs');
  if (eps?.dateKey) return eps.dateKey;

  const section = sectionHtml(html, 'profit-loss');
  if (!section) return null;

  const annual = tableHeadings(section)
    .filter((heading) => heading.text.toUpperCase() !== 'TTM' && heading.dateKey !== null)
    .map((heading) => heading.dateKey as string);
  if (annual.length > 0) return annual[annual.length - 1];

  // No header row at all: keep the original behaviour of the last date in the section.
  const keys = section.match(/data-date-key\s*=\s*["']([0-9]{4}-[0-9]{2}-[0-9]{2})["']/gi);
  if (!keys || keys.length === 0) return null;
  const last = keys[keys.length - 1].match(/["']([0-9]{4}-[0-9]{2}-[0-9]{2})["']/);
  return last ? last[1] : null;
}

/**
 * True when a company page links to a consolidated view of itself.
 *
 * Screener.in serves the standalone figures (the listed parent alone) at
 * /company/SLUG/ and, for a company with subsidiaries, labels each table
 * "Standalone Figures … / View Consolidated", linking to /company/SLUG/consolidated/.
 * A company without subsidiaries has nothing to link to. Matching on the link
 * text as well as the address keeps unrelated links from counting.
 */
export function linksToConsolidated(html: string): boolean {
  for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = anchor[1].match(/href\s*=\s*["']([^"']*)["']/i)?.[1] ?? '';
    if (!/\/consolidated\/?(?:[#?]|$)/i.test(href)) continue;
    if (textOf(anchor[2]).toLowerCase().includes('consolidated')) return true;
  }
  return false;
}

/**
 * Which reading to keep: the consolidated one, unless it describes an older
 * year than the standalone one. A group that stopped consolidating (it sold
 * its subsidiaries, say) can leave a consolidated page frozen in the past.
 */
export function preferConsolidated(
  standalone: StockFundamentals,
  consolidated: StockFundamentals
): boolean {
  if (consolidated.periodEnd && standalone.periodEnd) {
    return consolidated.periodEnd >= standalone.periodEnd;
  }
  return true;
}

function symbolToSlug(symbol: string): string {
  return symbol.replace(/\.NS$/i, '').toUpperCase();
}

function buildProvenance(params: {
  cacheHit: boolean;
  basis?: StockFundamentals['basis'];
  lastUpdated: Date;
  warnings?: string[];
  /** True when the figures come from a stored reading rather than a live one. */
  cacheAge?: boolean;
}): Provenance {
  const confidenceLevel = params.cacheAge ? 'medium' : params.warnings?.length ? 'medium' : 'high';
  return {
    source: params.basis
      ? `Screener.in (public company page, ${params.basis} figures)`
      : 'Screener.in (public company page)',
    cacheTTL: '1d',
    cacheHit: params.cacheHit,
    lastUpdated: params.lastUpdated.toISOString(),
    confidenceLevel,
    warnings: params.warnings?.length ? params.warnings : undefined,
  };
}

export interface FundamentalsResult {
  fundamentals: StockFundamentals | null;
  provenance: Provenance;
  /** Screener.in did not answer. False when it answered that it has no such company. */
  outage: boolean;
}

interface FundamentalsReading {
  fundamentals: StockFundamentals;
  /** What a reader has to know about these figures, for as long as they are shown. */
  warnings: string[];
  /** The group's figures could not be read, so these are not kept for a day. */
  incomplete?: boolean;
}

/**
 * Turn a company page into a fundamentals record, or null when the page does
 * not actually describe a company. Exported so tests can drive it with real
 * markup instead of a network call.
 */
export function parseFundamentalsHtml(html: string, symbol: string): StockFundamentals | null {
  const companyName = extractCompanyName(html);
  const marketCap = extractMetric(html, 'Market Cap');
  const currentPrice = extractMetric(html, 'Current Price');
  const peRatio = extractMetric(html, 'Stock P/E');
  const bookValue = extractMetric(html, 'Book Value');
  const dividendYield = extractMetric(html, 'Dividend Yield');
  const roe = extractMetric(html, 'ROE');
  const roce = extractMetric(html, 'ROCE');
  const faceValue = extractMetric(html, 'Face Value');
  const eps = extractAnnualEps(html);

  // A page that publishes no figures is an error page or a redirect, not a
  // company. The heading alone is not enough: a 404 page has one too.
  const published = [
    marketCap,
    currentPrice,
    peRatio,
    bookValue,
    roe,
    roce,
    faceValue,
  ].filter((value) => value !== null).length;

  if (published < 2) {
    return null;
  }

  // P/B is only meaningful against a positive book value. Negative equity makes
  // the ratio meaningless rather than merely unattractive.
  const pbRatio =
    currentPrice !== null && bookValue !== null && bookValue > 0
      ? currentPrice / bookValue
      : null;

  return {
    symbol,
    companyName: companyName ?? `${symbolToSlug(symbol)}`,
    peRatio,
    pbRatio,
    dividendYield,
    eps,
    bookValue,
    faceValue,
    sector: extractSector(html),
    industry: extractIndustry(html),
    roe,
    roce,
    periodEnd: extractPeriodEnd(html),
    fetchedAt: new Date().toISOString(),
  };
}

/** One company page, or a thrown error naming why it could not be read. */
async function requestPage(url: string, slug: string): Promise<string> {
  return withProviderSlot(async () => {
    const response = await askProvider('screener', url, { headers: { 'User-Agent': UA } }, REQUEST_TIMEOUT_MS);

    if (response.status === 404) {
      throw new Error(
        `Screener.in has no page for ${slug}. Its ticker may differ from the NSE symbol.`
      );
    }
    if (!response.ok) {
      throw new Error(`Screener.in returned HTTP ${response.status}`);
    }

    return response.text;
  });
}

/**
 * Read a company's figures, preferring the consolidated view.
 *
 * For a group, the standalone page describes the listed parent alone. Reliance
 * standalone shows a P/E near 40 and ROE under 8%, while the group it owns
 * (Jio, Retail) trades at a P/E near 22, which moves the verdict from
 * "Below" to "Around the middle". So when the standalone page links to a consolidated
 * view, that view is read too and used if it parses, validates and is not
 * older. Otherwise the standalone figures are kept, with a warning that says why,
 * rather than failing the request.
 */
async function readFundamentals(slug: string): Promise<FundamentalsReading> {
  const base = `https://www.screener.in/company/${encodeURIComponent(slug)}/`;
  const html = await requestPage(base, slug);
  const parsed = parseFundamentalsHtml(html, slug);

  if (!parsed) {
    throw new Error('Screener.in page did not contain recognisable company figures');
  }
  if (!isValidFundamentals(parsed)) {
    throw new Error('Parsed fundamentals failed validation and were discarded');
  }

  const standalone: StockFundamentals = { ...parsed, basis: 'standalone' };
  if (!linksToConsolidated(html)) {
    return { fundamentals: standalone, warnings: [] };
  }

  const fallback: FundamentalsReading = {
    fundamentals: standalone,
    incomplete: true,
    warnings: [
      'Consolidated figures could not be read, so these are standalone figures for the listed company alone, without its subsidiaries.',
    ],
  };

  try {
    const consolidatedHtml = await requestPage(`${base}consolidated/`, slug);
    const consolidated = parseFundamentalsHtml(consolidatedHtml, slug);
    if (!consolidated || !isValidFundamentals(consolidated)) return fallback;
    if (!preferConsolidated(standalone, consolidated)) {
      // A full answer, so it is kept like any other.
      return {
        fundamentals: standalone,
        warnings: [
          'The consolidated figures are from an earlier year, so these are standalone figures for the listed company alone, without its subsidiaries.',
        ],
      };
    }
    return { fundamentals: { ...consolidated, basis: 'consolidated' }, warnings: [] };
  } catch (err) {
    console.warn(logDetail('fundamentals', err));
    return fallback;
  }
}

const readShared = sharedAcrossServers(
  'fundamentals_v3',
  SHARED_TTL_S,
  readFundamentals,
  // The parent's figures standing in for the group's: try again next time.
  (reading) => !reading.incomplete
);

export async function fetchFundamentals(symbol: string): Promise<FundamentalsResult> {
  // v3: records carry `basis`, and group companies switched to consolidated
  // figures, so readings stored under v2 are not reused.
  const cacheKey = `fundamentals_v3_${symbol.replace(/\.NS$/i, '').toUpperCase()}`;
  const cached = cache.getEntry<FundamentalsReading>(cacheKey);
  increment('finalysis_cache_events_total', {
    cache: 'fundamentals',
    event: cached ? 'hit' : 'miss',
  });
  if (cached) {
    return {
      fundamentals: withListedSector(cached.data.fundamentals),
      provenance: buildProvenance({
        cacheHit: true,
        basis: cached.data.fundamentals.basis,
        lastUpdated: new Date(cached.data.fundamentals.fetchedAt),
        // True of the figures themselves, so of every visit that shows them.
        warnings: cached.data.warnings,
        cacheAge: true,
      }),
      outage: false,
    };
  }

  const slug = symbolToSlug(symbol);
  const warnings: string[] = [];

  const askedAt = Date.now();
  try {
    const reading = await cache.dedupe(cacheKey, () => readShared(slug));
    const { fundamentals } = reading;
    const readAt = Date.parse(fundamentals.fetchedAt);
    const stored = readAt < askedAt;

    if (!stored) {
      increment('finalysis_upstream_requests_total', { provider: 'fundamentals', result: 'success' });
    }
    cache.set(
      cacheKey,
      reading,
      reading.incomplete
        ? CONSOLIDATED_RETRY_TTL_MS
        : askedAt - readAt > SHARED_TTL_S * 1000
          ? BEING_REPLACED_TTL_MS
          : FUNDAMENTALS_TTL_MS,
      { staleTtl: FUNDAMENTALS_STALE_TTL_MS }
    );

    return {
      fundamentals: withListedSector(fundamentals),
      provenance: buildProvenance({
        cacheHit: stored,
        basis: fundamentals.basis,
        lastUpdated: new Date(readAt),
        warnings: reading.warnings,
        cacheAge: stored,
      }),
      outage: false,
    };
  } catch (err) {
    console.warn(logDetail('fundamentals', err));
    warnings.push(describeOutage('fundamentals', err));
    increment('finalysis_upstream_requests_total', {
      provider: 'fundamentals',
      result: err instanceof Error && err.name === 'RateLimited' ? 'rate_limited' : 'error',
    });

    // Stale-while-error: a previous reading of this company is far better than
    // nothing, provided the caller is told it is stale.
    const stale = cache.getStale<FundamentalsReading>(cacheKey);
    if (stale) {
      increment('finalysis_cache_events_total', { cache: 'fundamentals', event: 'stale_fallback' });
      increment('finalysis_degraded_responses_total', { reason: 'fundamentals_unavailable' });
      return {
        fundamentals: withListedSector(stale.data.fundamentals),
        provenance: buildProvenance({
          cacheHit: true,
          basis: stale.data.fundamentals.basis,
          lastUpdated: new Date(stale.data.fundamentals.fetchedAt),
          warnings: [...warnings, ...stale.data.warnings],
        }),
        outage: true,
      };
    }

    return {
      fundamentals: null,
      provenance: buildProvenance({ cacheHit: false, lastUpdated: new Date(), warnings }),
      outage: !hasNoRecord(err),
    };
  }
}
