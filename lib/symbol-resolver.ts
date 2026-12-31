/**
 * Symbol Resolution Layer
 * Translates human input to canonical NSE tickers
 * 
 * Deterministic, fast, no external API dependencies
 */

import nifty50 from '@/data/nifty50.json';
import nifty500 from '@/data/nifty500.json';
import stocksIndex from '@/data/stocks.json';

export interface SymbolEntry {
  symbol: string;
  name: string;
  aliases: string[];
  sector: string;
  industry?: string;
}

type NormalizedSymbolEntry = {
  symbol: string;
  name: string;
  sector: string;
  industry?: string;
  normalizedName: string;
  normalizedAliases: string[];
  normalizedSymbol: string;
  /** Distinct letters across every string this entry can be matched on. */
  chars: Set<string>;
};

type ResolvedSector =
  | 'Information Technology'
  | 'Banking & Financial Services'
  | 'FMCG & Consumer'
  | 'Pharma & Healthcare'
  | 'Auto & Mobility'
  | 'Energy & Utilities'
  | 'Metals & Mining'
  | 'Infrastructure & Industrials'
  | 'Chemicals'
  | 'Real Estate'
  | 'Telecom & Media'
  | 'Textiles & Apparel'
  | 'Agriculture'
  | 'Other';

export interface ResolveSymbolOptions {
  sector?: string;
  limit?: number;
}

/**
 * Normalize input string for matching
 * - Lowercase
 * - Strip punctuation
 * - Collapse whitespace
 * - Remove .ns/.nse and .bo/.bse suffixes. The page already accepts ITC.BO in
 *   its URL, and search sent "itc.bo" to five unrelated suggestions (#63).
 */
function normalize(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/\.(?:nse?|bse?|bo)$/i, '')
    .replace(/[^\w\s]/g, '') // Remove punctuation except alphanumeric and space
    .replace(/\s+/g, ' ')     // Collapse whitespace
    .trim();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Only the previous row is ever needed. Search does this many thousands of
  // times, so a whole table for each comparison took most of its time.
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  let current = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    [previous, current] = [current, previous];
  }

  return previous[b.length];
}

/**
 * Calculate token overlap score
 * Counts how many words from the input appear in the target string
 */
function tokenOverlapScore(input: string, target: string): number {
  const inputTokens = input.split(/\s+/).filter(t => t.length > 0);
  const targetTokens = target.split(/\s+/).filter(t => t.length > 0);
  
  const matches = inputTokens.filter(token =>
    targetTokens.some(targetToken => targetToken.includes(token) || token.includes(targetToken))
  ).length;
  
  return matches / Math.max(inputTokens.length, 1);
}

function getCandidateTokens(target: string): string[] {
  const parts = target.split(/\s+/).filter((token) => token.length > 1);
  return Array.from(new Set([target, ...parts]));
}

function typoSimilarity(query: string, target: string): number {
  if (!query || !target) return 0;

  const queryLen = query.length;
  const targetLen = target.length;
  const lenDiff = Math.abs(queryLen - targetLen);

  if (lenDiff > 2) return 0;

  const distance = levenshteinDistance(query, target);

  if (distance === 0) return 1;
  if (distance === 1) return 0.95;
  if (distance === 2 && Math.min(queryLen, targetLen) >= 6) return 0.86;

  return 0;
}

function bestTypoSimilarity(query: string, entry: NormalizedSymbolEntry): number {
  const targets = [entry.normalizedName, ...entry.normalizedAliases, entry.normalizedSymbol]
    .flatMap((target) => getCandidateTokens(target));

  let best = 0;
  for (const target of targets) {
    best = Math.max(best, typoSimilarity(query, target));
    if (best >= 0.95) break;
  }

  return best;
}

function bestEditDistance(query: string, entry: NormalizedSymbolEntry): number {
  const targets = [entry.normalizedName, ...entry.normalizedAliases, entry.normalizedSymbol]
    .flatMap((target) => getCandidateTokens(target));

  let best = Number.POSITIVE_INFINITY;
  for (const target of targets) {
    if (!target) continue;
    if (Math.abs(query.length - target.length) > 4) continue;
    best = Math.min(best, levenshteinDistance(query, target));
  }

  return Number.isFinite(best) ? best : 999;
}

  function stringSimilarity(query: string, target: string): number {
    if (!query || !target) return 0;
    if (query === target) return 1;

    const maxLength = Math.max(query.length, target.length);
    if (maxLength === 0) return 0;

    const distance = levenshteinDistance(query, target);
    const editScore = 1 - distance / maxLength;
    const overlapScore = tokenOverlapScore(query, target);

    let containsScore = 0;
    if (target.includes(query)) {
      containsScore = target.startsWith(query) ? 0.92 : 0.84;
    }

    return clamp(Math.max(containsScore, (editScore * 0.7) + (overlapScore * 0.3)), 0, 1);
  }

  const SECTOR_ALIASES: Record<string, ResolvedSector> = {
    'information technology': 'Information Technology',
    technology: 'Information Technology',
    it: 'Information Technology',
    banking: 'Banking & Financial Services',
    financials: 'Banking & Financial Services',
    finance: 'Banking & Financial Services',
    'banking financials': 'Banking & Financial Services',
    'banking-financials': 'Banking & Financial Services',
    'banking & financial services': 'Banking & Financial Services',
    fmcg: 'FMCG & Consumer',
    consumer: 'FMCG & Consumer',
    retail: 'FMCG & Consumer',
    'fmcg consumer': 'FMCG & Consumer',
    'fmcg & consumer': 'FMCG & Consumer',
    pharma: 'Pharma & Healthcare',
    pharmaceutical: 'Pharma & Healthcare',
    healthcare: 'Pharma & Healthcare',
    'pharma healthcare': 'Pharma & Healthcare',
    'pharma & healthcare': 'Pharma & Healthcare',
    auto: 'Auto & Mobility',
    automobile: 'Auto & Mobility',
    mobility: 'Auto & Mobility',
    'auto mobility': 'Auto & Mobility',
    'auto & mobility': 'Auto & Mobility',
    energy: 'Energy & Utilities',
    utilities: 'Energy & Utilities',
    'energy utilities': 'Energy & Utilities',
    'energy & utilities': 'Energy & Utilities',
    metals: 'Metals & Mining',
    mining: 'Metals & Mining',
    'metals mining': 'Metals & Mining',
    'metals & mining': 'Metals & Mining',
    infrastructure: 'Infrastructure & Industrials',
    infra: 'Infrastructure & Industrials',
    industrials: 'Infrastructure & Industrials',
    'infrastructure industrials': 'Infrastructure & Industrials',
    'infrastructure & industrials': 'Infrastructure & Industrials',
    chemical: 'Chemicals',
    chemicals: 'Chemicals',
    realty: 'Real Estate',
    'real estate': 'Real Estate',
    telecom: 'Telecom & Media',
    media: 'Telecom & Media',
    communication: 'Telecom & Media',
    'telecom media': 'Telecom & Media',
    'telecom & media': 'Telecom & Media',
    textiles: 'Textiles & Apparel',
    textile: 'Textiles & Apparel',
    apparel: 'Textiles & Apparel',
    'textiles apparel': 'Textiles & Apparel',
    'textiles & apparel': 'Textiles & Apparel',
    agriculture: 'Agriculture',
    agri: 'Agriculture',
    other: 'Other',
  };

  function canonicalizeSectorFilter(input?: string): ResolvedSector | null {
    if (!input || input.trim().length === 0) return null;

    const normalizedSector = input.trim().toLowerCase();
    if (normalizedSector === 'all') return null;

    if (SECTOR_ALIASES[normalizedSector]) {
      return SECTOR_ALIASES[normalizedSector];
    }

    const fromTitleCase = (Object.values(SECTOR_ALIASES) as string[]).find(
      (sector) => sector.toLowerCase() === normalizedSector
    );

    return (fromTitleCase as ResolvedSector | undefined) ?? null;
  }

export interface ResolutionResult {
  type: 'exact' | 'confident' | 'suggestions' | 'not-found';
  symbol?: string;      // For exact/confident: canonical ticker
  name?: string;        // For exact/confident: company name
  sector?: string;
  industry?: string;
  message?: string;     // Display message for user
  suggestions?: Array<{
    symbol: string;
    name: string;
    sector: string;
    industry?: string;
  }>;
}

  const symbols = stocksIndex as SymbolEntry[];

const normalizedEntries: NormalizedSymbolEntry[] = symbols.map((entry) => {
  const normalizedName = normalize(entry.name);
  const normalizedAliases = entry.aliases.map(normalize);
  const normalizedSymbol = normalize(entry.symbol);
  return {
    symbol: entry.symbol,
    name: entry.name,
    sector: entry.sector,
    industry: entry.industry,
    normalizedName,
    normalizedAliases,
    normalizedSymbol,
    /** Distinct letters across every string this entry can be matched on. */
    chars: new Set([normalizedName, normalizedSymbol, ...normalizedAliases].join('').split('')),
  };
});

  const entriesBySymbol = new Map(normalizedEntries.map((entry) => [entry.symbol.toUpperCase(), entry]));

  /** The dataset row exactly as checked in, keyed by canonical ticker. */
  const rawBySymbol = new Map(symbols.map((entry) => [entry.symbol.toUpperCase(), entry]));

  /** How many NSE tickers the product actually covers. Used in user-facing copy. */
  export const COVERED_SYMBOL_COUNT = normalizedEntries.length;

  /** Covered tickers in a stable, sorted order so job slices are reproducible. */
  export const COVERED_SYMBOLS: string[] = normalizedEntries
    .map((entry) => entry.symbol.replace(/\.NS$/i, '').toUpperCase())
    .sort();

  function inSector(entry: NormalizedSymbolEntry, sectorFilter: ResolvedSector | null): boolean {
    if (!sectorFilter) return true;
    return entry.sector === sectorFilter;
  }

  /**
   * Words that say nothing about which company is meant. "apple india" must not
   * match every company with India in its name.
   */
  const GENERIC_QUERY_WORDS = new Set([
    'india', 'indian', 'limited', 'ltd', 'the', 'and', 'of', 'co', 'company', 'corporation',
    'corp', 'industries', 'enterprises', 'group', 'holdings', 'share', 'shares', 'stock',
    'stocks', 'price', 'nse', 'bse',
  ]);

  /**
   * Whether an entry has any real claim to a query, before it is scored (#63).
   *
   * The fuzzy score rewards shared letters, so "apple" scored 0.35 or more
   * against Prakash Pipes and S. P. Apparels and was offered as "Please select".
   * A candidate now needs a word of the query to be one of its words, the start
   * of one (three letters or more), or a typo of one: one edit away, or two when
   * both words have seven letters or more. At six, two edits joined "sensex" to
   * Syntex and "amazon" to Avalon.
   */
  const TWO_EDIT_MIN_LENGTH = 7;

  function isRelated(query: string, entry: NormalizedSymbolEntry): boolean {
    const queryWords = query
      .split(' ')
      .filter((word) => word.length >= 2 && !GENERIC_QUERY_WORDS.has(word));
    if (queryWords.length === 0) return false;

    const entryWords = [entry.normalizedName, ...entry.normalizedAliases, entry.normalizedSymbol].flatMap(
      (target) => getCandidateTokens(target)
    );

    return queryWords.some((word) =>
      entryWords.some((target) => {
        if (target === word) return true;
        if (word.length >= 3 && target.startsWith(word)) return true;
        if (Math.abs(target.length - word.length) > 2) return false;
        const distance = levenshteinDistance(word, target);
        return distance <= 1 || (distance <= 2 && Math.min(word.length, target.length) >= TWO_EDIT_MIN_LENGTH);
      })
    );
  }

  /**
   * A cheap necessary condition for a fuzzy match.
   *
   * A Levenshtein distance of two or less means two strings differ in at most
   * two characters, so they must share nearly every distinct letter of the
   * query. Testing that with a set intersection costs nothing and eliminates
   * almost the whole dataset for a query that matches nothing, which is what
   * stopped a single unmatched keystroke from blocking the event loop for half
   * a second. It cannot discard a real match, because the condition is
   * necessary rather than sufficient.
   */
  function couldBeFuzzyMatch(queryChars: Set<string>, entry: NormalizedSymbolEntry): boolean {
    let shared = 0;
    for (const char of queryChars) {
      if (entry.chars.has(char)) shared += 1;
    }
    return shared >= Math.max(2, queryChars.size - 2);
  }

  function scoreEntry(query: string, entry: NormalizedSymbolEntry): number {
    const nameScore = stringSimilarity(query, entry.normalizedName);

    let aliasScore = 0;
    for (const alias of entry.normalizedAliases) {
      aliasScore = Math.max(aliasScore, stringSimilarity(query, alias));
    }

    const symbolScore = stringSimilarity(query, entry.normalizedSymbol);
    const prefixBoost = entry.normalizedName.startsWith(query) ? 0.08 : 0;
    const typoScore = bestTypoSimilarity(query, entry);

    // A near miss on the ticker is stronger evidence than a near miss anywhere
    // in a long company name. Typing "relaince" has to land on RELIANCE, not
    // on every other company that happens to contain the word Reliance.
    const symbolTypoScore = typoSimilarity(query, entry.normalizedSymbol);

    return clamp(
      Math.max(
        symbolTypoScore,
        nameScore + prefixBoost,
        aliasScore * 0.95,
        symbolScore * 0.9,
        typoScore * 0.9
      ),
      0,
      1
    );
  }

  function formatSuggestions(entries: NormalizedSymbolEntry[], limit: number): ResolutionResult['suggestions'] {
    return entries.slice(0, limit).map((entry) => ({
      symbol: entry.symbol,
      name: entry.name,
      sector: entry.sector,
      industry: entry.industry,
    }));
  }

  function resolveCandidatesBySector(sector?: string): {
    candidates: NormalizedSymbolEntry[];
    sectorFilter: ResolvedSector | null;
  } {
    const sectorFilter = canonicalizeSectorFilter(sector);
    if (!sectorFilter) {
      return { candidates: normalizedEntries, sectorFilter };
    }

    return {
      candidates: normalizedEntries.filter((entry) => inSector(entry, sectorFilter)),
      sectorFilter,
    };
  }

  export function getAvailableSectors(): string[] {
    return Array.from(new Set(normalizedEntries.map((entry) => entry.sector))).sort((a, b) => a.localeCompare(b));
  }

  export function isSymbolInSector(symbol: string, sector?: string): boolean {
    const canonicalSector = canonicalizeSectorFilter(sector);
    if (!canonicalSector) return true;

    const normalizedSymbol = symbol.toUpperCase().trim();
    const withSuffix = normalizedSymbol.endsWith('.NS') ? normalizedSymbol : `${normalizedSymbol}.NS`;
    const entry = entriesBySymbol.get(withSuffix);

    return entry ? inSector(entry, canonicalSector) : false;
  }

const NIFTY_50 = new Set(nifty50.symbols.map((symbol) => `${symbol}.NS`));
const NIFTY_500 = new Set(Object.values(nifty500.industries).flat().map((symbol) => `${symbol}.NS`));

/** Among equally good matches, the companies most people mean, then by name. */
function byProminence(a: { symbol: string; name: string }, b: { symbol: string; name: string }): number {
  return Number(NIFTY_50.has(b.symbol)) - Number(NIFTY_50.has(a.symbol)) || a.name.localeCompare(b.name);
}

const MARKET_WORDS = /^(?:shares?|stocks?|prices?|today|live|news|results?|nse|bse)$/i;

/**
 * The company in "ITC share price today", which is how people search the web.
 *
 * Without this, those words were matched against company names: "ITC share
 * price" opened VL E-Governance, and "HDFC Bank share price" found nothing.
 */
export function companyPart(query: string): string {
  const asked = normalize(query);
  if (normalizedEntries.some((entry) => entry.normalizedName === asked)) return query.trim();
  const words = query.trim().split(/\s+/);
  while (words.length > 1 && MARKET_WORDS.test(words[words.length - 1])) words.pop();
  return words.join(' ');
}

/** Whether the search is for an index, which the market page shows. */
export const namesAnIndex = (query: string): boolean => /\b(?:nifty|sensex)\b/i.test(query);

/**
 * Other companies whose name starts with the same words: HDFC Life, for "hdfc".
 * The first match is still the answer. These say that it is not the only one.
 */
export function namesakes(query: string, found: string, sector?: string, limit = 7): SymbolEntry[] {
  const start = `${normalize(query)} `;
  if (start.length < 3) return [];
  return resolveCandidatesBySector(sector)
    .candidates.filter(
      (entry) =>
        entry.symbol !== found &&
        [entry.normalizedName, ...entry.normalizedAliases].some((name) => name.startsWith(start))
    )
    .sort(byProminence)
    .slice(0, limit)
    .map((entry) => rawBySymbol.get(entry.symbol.toUpperCase())!);
}

/**
 * Resolve human input to NSE symbol(s)
 * 
 * Matching logic in order:
 * 1. Exact alias match
 * 2. Exact name match
 * 3. Partial name match (starts with)
 * 4. Token overlap scoring
 * 5. If multiple candidates with similar scores: return top 3-5 suggestions
 * 
 * Returns:
 * - 'exact': Single confident match found
 * - 'confident': Single match but not exact
 * - 'suggestions': Multiple candidates, user must choose
 * - 'not-found': No matches
 */
export function resolveSymbol(query: string, options: ResolveSymbolOptions = {}): ResolutionResult {
  if (!query || query.trim().length === 0) {
    return { type: 'not-found', message: 'Please enter a stock name or ticker' };
  }

  const limit = clamp(options.limit ?? 5, 1, 10);
  const normalized = normalize(query);
  const { candidates, sectorFilter } = resolveCandidatesBySector(options.sector);

  if (sectorFilter && candidates.length === 0) {
    return {
      type: 'not-found',
      message: `No stocks found in sector "${sectorFilter}".`,
    };
  }

  if (candidates.length === 0) {
    return {
      type: 'not-found',
      message: 'No stocks are currently available in the local index.',
    };
  }

  // 1. Exact alias match. A former name can belong to more than one company:
  // the old Tata Motors became both TMPV and TMCV, so the reader chooses.
  const aliasMatches = candidates.filter((entry) => entry.normalizedAliases.includes(normalized));
  if (aliasMatches.length > 1) {
    return {
      type: 'suggestions',
      message: 'Multiple results found. Please select:',
      suggestions: formatSuggestions(
        [...aliasMatches].sort(byProminence),
        limit
      ),
    };
  }
  if (aliasMatches.length === 1) {
    const [entry] = aliasMatches;
    return {
      type: 'exact',
      symbol: entry.symbol,
      name: entry.name,
      sector: entry.sector,
      industry: entry.industry,
      message: `Showing results for ${entry.name}`,
    };
  }

  // 2. Exact name match
  for (const entry of candidates) {
    if (entry.normalizedName === normalized) {
      return {
        type: 'exact',
        symbol: entry.symbol,
        name: entry.name,
        sector: entry.sector,
        industry: entry.industry,
        message: `Showing results for ${entry.name}`,
      };
    }
  }

  // 3. Partial substring match
  const partialMatches = candidates
    .map((entry) => {
      const nameStartsWith = entry.normalizedName.startsWith(normalized);
      const nameContains = entry.normalizedName.includes(normalized);
      const aliasContains = entry.normalizedAliases.some((alias) => alias.includes(normalized));

      if (!nameContains && !aliasContains) {
        return null;
      }

      return {
        entry,
        score: (nameStartsWith ? 3 : 0) + (nameContains ? 2 : 0) + (aliasContains ? 1 : 0),
      };
    })
    .filter((item): item is { entry: NormalizedSymbolEntry; score: number } => item !== null)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return byProminence(a.entry, b.entry);
    });

  if (partialMatches.length === 1) {
    return {
      type: 'confident',
      symbol: partialMatches[0].entry.symbol,
      name: partialMatches[0].entry.name,
      sector: partialMatches[0].entry.sector,
      industry: partialMatches[0].entry.industry,
      message: `Showing results for ${partialMatches[0].entry.name}`,
    };
  }

  if (partialMatches.length > 1) {
    return {
      type: 'suggestions',
      message: 'Multiple results found. Please select:',
      suggestions: formatSuggestions(partialMatches.map((item) => item.entry), limit),
    };
  }

  // 4. Token similarity and fuzzy score
  // The character prefilter runs first so a query that matches nothing skips
  // the edit-distance work entirely.
  const queryChars = new Set(normalized.split(''));
  const scores = candidates
    .filter((entry) => couldBeFuzzyMatch(queryChars, entry) && isRelated(normalized, entry))
    .map((entry) => ({
      entry,
      score: scoreEntry(normalized, entry),
      distance: bestEditDistance(normalized, entry),
    }));

  // Filter entries with meaningful similarity
  const meaningful = scores.filter((s) => s.score >= 0.35);

  if (meaningful.length === 0) {
    return {
      type: 'not-found',
      message: `No results for "${query}". Try searching by company name.`,
    };
  }

  // Sort by score descending
  meaningful.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.distance !== b.distance) return a.distance - b.distance;
    return byProminence(a.entry, b.entry);
  });

  // Open the top candidate only if it is strong, clearly ahead, and a company
  // many people look for. For a smaller one, a near miss is as likely to be a
  // name NSE does not list: "apple" opened APPL Containers the week it listed.
  const top = meaningful[0];
  const second = meaningful[1];

  if (
    NIFTY_500.has(top.entry.symbol) &&
    top.score >= 0.82 &&
    (!second || top.score - second.score >= 0.12)
  ) {
    return {
      type: 'confident',
      symbol: top.entry.symbol,
      name: top.entry.name,
      sector: top.entry.sector,
      industry: top.entry.industry,
      message: `Showing results for ${top.entry.name}`,
    };
  }

  // Return top 3-5 suggestions. A lone candidate that missed the bar above is
  // still only a suggestion: marking it confident sent Go straight to it, so
  // "amazon" opened Avalon Technologies.
  const topSuggestions = meaningful.slice(0, limit);

  return {
    type: 'suggestions',
    message: 'Multiple results found. Please select:',
    suggestions: formatSuggestions(topSuggestions.map((s) => s.entry), limit),
  };
}

/**
 * True when the ticker is one Fin-alysis actually claims to cover.
 *
 * Routes use this before any upstream request so that an unknown ticker costs
 * a map lookup rather than a scrape of a third-party site.
 */
export function isKnownSymbol(symbol: string): boolean {
  const normalized = symbol.toUpperCase().trim().replace(/\.NS$/i, '');
  if (!normalized) return false;
  return entriesBySymbol.has(`${normalized}.NS`);
}

/** The dataset entry for a ticker, or null when it is not covered. */
export function getSymbolEntry(symbol: string): SymbolEntry | null {
  const normalized = symbol.toUpperCase().trim().replace(/\.NS$/i, '');
  if (!normalized) return null;
  return rawBySymbol.get(`${normalized}.NS`) ?? null;
}

/**
 * Extract and validate a symbol string
 * Handles bare tickers like "ITC", "ITC.NS", "itc.ns"
 * Returns canonical symbol or null
 */
export function extractSymbol(input: string): string | null {
  if (!input || input.trim().length === 0) return null;

  const normalized = normalize(input);

  // Direct symbol match (case-insensitive)
  for (const entry of normalizedEntries) {
    if (entry.normalizedSymbol === normalized) {
      return entry.symbol;
    }
  }

  return null;
}
