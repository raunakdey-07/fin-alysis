import cache from '@/lib/cache';
import { sharedAcrossServers } from '@/lib/cache/shared';
import { formatExchangeDateTime } from '@/lib/format';
import { ConfidenceLevel, NewsItem, Provenance } from '@/types';
import { describeOutage, logDetail } from '@/lib/errors';
import { askProvider } from '@/lib/utils/ask-provider';
import { increment } from '@/lib/observability/metrics';
import '@/lib/observability/definitions';
import stocks from '@/data/stocks.json';
import { oneHeadlinePerStory } from './same-story';
import { readHeadlines } from './tone-model';

/**
 * News retrieval and tone estimation.
 *
 * The rules that keep this trustworthy:
 *
 * 1. Only articles we actually retrieved and that carry a real publication
 *    date are counted. Nothing is back-filled with "now".
 * 2. Tone is not reported at all below a minimum sample. One headline is not
 *    a signal about a company, and saying "positive" on one article is worse
 *    than saying nothing. Past that sample, a reading needs the headlines
 *    themselves to carry a direction, and reports neutral when they do not.
 * 3. Company matching is token-based. A short ticker like LT must not match
 *    the "lt" inside the word "result".
 * 4. Stand-in research links are marked as such and never carry a tone.
 */

const GOOGLE_NEWS_ENDPOINT = 'https://news.google.com/rss/search';
const REQUEST_TIMEOUT_MS = 8_000;
const NEWS_TTL_MS = 60 * 60 * 1000;
/** Cache a miss briefly too, so a dead symbol cannot re-hammer the provider. */
const NEWS_EMPTY_TTL_MS = 5 * 60 * 1000;
/** Market headlines go out of date within a session. */
const MARKET_NEWS_TTL_MS = 15 * 60 * 1000;
/** A stored reading past its time is being replaced as it is answered. */
const NEWS_REPLACED_TTL_MS = 2 * 1000;
/** Older than this, a new reading is waited for rather than fetched behind the old one. */
const NEWS_TOO_OLD_MS = 6 * 60 * 60 * 1000;
/** If Google News stops answering, yesterday's headlines beat none. */
const NEWS_STALE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_ARTICLES = 8;

/** Below this many retrieved articles we report no tone at all. */
export const MIN_ARTICLES_FOR_TONE = 5;

/**
 * Below this many headlines carrying a direction, we report neutral.
 *
 * A fixed count rather than a share of the sample, because the share is the
 * wrong denominator. A feed pads itself with "Share Price Live Updates" and
 * "Prediction for Tomorrow", which carry no direction at all, so three
 * strongly negative headlines out of eight is 37% and looked like no signal at
 * all. On a real Infosys feed that was "shares hit a 6-year low", "stock
 * crash" and "shares fall 5% in 5 sessions". Two is a stray keyword; three
 * pointing the same way is a story.
 */
export const MIN_DIRECTIONAL_FOR_TONE = 3;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

/**
 * Direction is not a property of a word.
 *
 * "Record" is good news in "record profit" and bad news in "record low".
 * "Cuts" is good news in "cuts costs" and bad news in "cuts dividend". "Debt"
 * is bad news about debt and good news about shedding it. Scoring the bare
 * words read every one of those backwards, so "Company posts record low
 * profit" came out at a confident +1 and "Company cuts costs by 20%" came out
 * negative.
 *
 * So a word that is only directional in company is not in the single-word list
 * at all. It appears in a phrase below instead, and a phrase is matched before
 * any single word and masks the words inside it.
 */
const POSITIVE_PHRASES = [
  'record high', 'record highs', 'all time high', 'all time highs',
  'year high', 'month high', 'week high', 'multi year high',
  'record profit', 'record revenue', 'record order book', 'record dividend',
  'profit rises', 'profit rose', 'profit grew', 'profit grows', 'profit growth',
  'raises dividend', 'raised dividend', 'hikes dividend', 'hiked dividend',
  'dividend hike', 'dividend raised', 'dividend increase',
  'wins order', 'wins orders', 'bags order', 'bags orders', 'bagged order',
  'wins contract', 'wins contracts', 'bags contract', 'bags contracts',
  'secures order', 'secures contract', 'bags deal', 'wins deal',
  'cuts cost', 'cuts costs', 'cut cost', 'cut costs', 'cost cuts', 'cost cutting',
  'slashes cost', 'slashes costs', 'slash cost', 'slash costs',
  'cuts debt', 'cut debt', 'pays off debt', 'pay off debt', 'repaid debt',
  'debt free', 'debt-free', 'debt reduction', 'reduce debt', 'reduces debt',
  'reduced debt', 'deleveraging', 'deleverages',
  'beats estimates', 'beat estimates', 'beats expectations', 'beat expectations',
  'exceeds estimates', 'exceeded estimates', 'tops estimates',
  'raises guidance', 'raised guidance', 'hikes guidance', 'boosts guidance',
];

const NEGATIVE_PHRASES = [
  'record low', 'record lows', 'all time low', 'all time lows',
  // "6-year low", "52-week low" and "3-month low" are the same fact with a
  // number in front, and a real feed is full of them. One headline reading
  // "shares hit a 6-year low" scored exactly zero before this.
  'year low', 'month low', 'week low', 'year lows', 'multi year low',
  'record loss', 'record decline', 'record losses',
  'fine of', 'fines of', 'imposes fine', 'imposes a fine', 'imposed fine', 'imposed a fine',
  'slaps fine', 'slaps a fine', 'pays fine', 'pays a fine', 'faces fine', 'faces a fine',
  'levies fine', 'levies a fine',
  // Indian outlets usually put the amount first: "imposes Rs 10 lakh fine on".
  'fine on', 'lakh fine', 'crore fine',
  'crosses below', 'cross below', 'falls below', 'fell below', 'drops below',
  'slides below', 'slips below', 'trades below', 'traded below',
  'profit falls', 'profit fell', 'profit drops', 'profit decline', 'profit declined',
  'dividend cut', 'dividend cuts', 'cuts dividend', 'cut dividend',
  'slashes dividend', 'slash dividend', 'dividend slashed',
  'loses order', 'loses orders', 'lost order', 'lost orders',
  'cancels order', 'cancels orders', 'cancelled order', 'cancelled orders',
  'order cancelled', 'orders cancelled', 'loses contract', 'lost contract',
  'cuts jobs', 'cut jobs', 'job cuts',
  'awaits approval', 'awaiting approval', 'pending approval', 'approval denied',
  'denied approval', 'rejects approval',
  'profit warning', 'earnings warning', 'guidance cut', 'cuts guidance',
  'cut guidance', 'slashes guidance', 'slash guidance',
  'misses estimates', 'missed estimates', 'misses expectations',
  'missed expectations', 'falls short', 'fell short', 'cuts forecast',
  'debt rises', 'rising debt', 'debt concern', 'debt concerns', 'debt worry',
  'debt worries', 'debt stress', 'debt crisis',
];

/**
 * Single words that are directional on their own.
 *
 * The past and plural forms matter more than they look. "Falls" was here and
 * "fell" was not, so a headline reading "Reliance fell 25% this year" scored
 * exactly zero, and most of a real feed scores zero for reasons like that.
 *
 * "Profit" and "loss" are deliberately absent, though they are the two most
 * obviously directional words in the language. They are metrics, not verdicts:
 * a record low profit, a loss narrowed to nothing and a profit cut all carry
 * them. Scoring them on their own put "record low profit" above zero, so the
 * direction now lives in phrases such as "profit rises" and "profit falls".
 */
const POSITIVE_TERMS = [
  'growth', 'surge', 'surges', 'rally', 'rallies', 'beat',
  'beats', 'upgrade', 'upgraded', 'upgrades', 'expansion', 'wins', 'win', 'strong',
  'robust', 'recovery', 'recovers', 'outperform', 'outperforms', 'buyback',
  'partnership', 'acquisition', 'highs', 'gains', 'gain', 'raises', 'boost',
  'boosts', 'rise', 'rises', 'rose', 'climb', 'climbs', 'climbed', 'jump',
  'jumps', 'jumped', 'advance', 'advances', 'lift', 'lifts', 'soar', 'soars',
  'exceed', 'exceeds', 'expand', 'expands', 'expanded', 'approval', 'approved',
  'approves',
];

const NEGATIVE_TERMS = [
  'loss', 'losses', 'decline', 'declines', 'falls', 'fall', 'fell', 'weak',
  'weaker', 'miss', 'misses', 'downgrade', 'downgraded', 'probe', 'investigation',
  'fraud', 'penalty', 'fined', 'fines', 'lawsuit', 'default', 'layoff', 'layoffs',
  'shutdown', 'halt', 'halts', 'slash', 'warning', 'warns', 'resigns', 'resigned',
  'bankruptcy', 'scam', 'crash', 'crashes', 'slump', 'selloff', 'lows', 'tumble',
  'tumbles', 'plunge', 'plunges', 'plummet', 'plummets', 'slip', 'slips',
  'slide', 'slides', 'tank', 'tanks', 'sink', 'sinks', 'drop', 'drops', 'falling',
  'worry', 'worried', 'worries', 'concern', 'concerns', 'flag', 'flags', 'flagged',
  'recall', 'setback', 'setbacks', 'delay', 'delays', 'downturn', 'bailout',
  'slows', 'slowdown', 'cuts', 'lays off', 'lose', 'loses', 'lost',
];

const NEGATORS = ['not', 'no', 'never', 'without', 'avoids', 'avoided', 'fails', 'failed', 'unlikely'];

/**
 * A negated term flips rather than being discounted.
 *
 * Discounting it left "Company reports no loss" at -0.5, so a company telling
 * the market it lost nothing read as half-negative. Flipping is wrong for a
 * negated noun phrase, which is what the phrases above are for: treating "not a
 * profit warning" as a single flipped phrase lands it positive, where treating
 * "profit" and "warning" as two separate terms does not.
 */
const NEGATED_WEIGHT = 0.8;

function buildWordPattern(terms: string[]): RegExp {
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`\\b(${escaped.join('|')})\\b`, 'gi');
}

/** Phrases first, so a word inside one is already claimed when the words run. */
const PATTERNS: { pattern: RegExp; sign: 1 | -1 }[] = [
  { pattern: buildWordPattern(POSITIVE_PHRASES), sign: 1 },
  { pattern: buildWordPattern(NEGATIVE_PHRASES), sign: -1 },
  { pattern: buildWordPattern(POSITIVE_TERMS), sign: 1 },
  { pattern: buildWordPattern(NEGATIVE_TERMS), sign: -1 },
];

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => safeFromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeFromCodePoint(Number(dec)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function safeFromCodePoint(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

function stripTags(value: string): string {
  return decodeEntities(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** FNV-1a, used only to give React a stable key per article. */
function stableId(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function tagOf(xml: string, tag: string): string | null {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return match ? match[1] : null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function attributeOf(xml: string, tag: string, attribute: string): string | null {
  const match = xml.match(new RegExp(`<${tag}[^>]*\\b${attribute}=["']([^"']*)["']`, 'i'));
  return match ? match[1] : null;
}

function normalizeTitle(title: string): string {
  return stripTags(title).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export interface ParsedArticle {
  title: string;
  link: string;
  source: string;
  pubDate: string;
}

/**
 * Social and forum sites Google News lists alongside newsrooms (#65).
 *
 * A LinkedIn post of a CNBC TV18 article, or a YouTube video titled "ITC share
 * price LIVE", was counted and scored like an article, so one story could push
 * a company over MIN_ARTICLES_FOR_TONE. The panel says its headlines are written
 * by newsrooms; these are not. Matched on the `<source url>` host, then on the
 * source name when Google gives no URL. Add a site here to drop it.
 */
export const SOCIAL_SOURCE_HOSTS = [
  'linkedin.com',
  'youtube.com',
  'x.com',
  'twitter.com',
  'facebook.com',
  'instagram.com',
  'reddit.com',
  'quora.com',
  'threads.net',
] as const;

const SOCIAL_SOURCE_NAMES = new Set([
  'linkedin',
  'youtube',
  'x',
  'twitter',
  'facebook',
  'instagram',
  'reddit',
  'quora',
  'threads',
]);

export function isSocialSource(source: string, sourceUrl: string | null): boolean {
  if (sourceUrl) {
    try {
      const host = new URL(sourceUrl).hostname.toLowerCase().replace(/^www\./, '');
      if (SOCIAL_SOURCE_HOSTS.some((social) => host === social || host.endsWith(`.${social}`))) {
        return true;
      }
    } catch {
      // Not a URL; fall back to the name.
    }
  }
  return SOCIAL_SOURCE_NAMES.has(source.trim().toLowerCase());
}

/**
 * Parse a Google News RSS payload. Articles without a usable link or a valid
 * publication date are dropped rather than defaulted to the current time.
 */
export function parseRssFeed(xml: string): ParsedArticle[] {
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const seen = new Set<string>();
  const articles: ParsedArticle[] = [];

  for (const item of items) {
    const rawTitle = tagOf(item, 'title');
    const link = tagOf(item, 'link');
    const pubDate = tagOf(item, 'pubDate');

    if (!rawTitle || !link || !pubDate) continue;

    const publishedAt = Date.parse(stripTags(pubDate));
    if (Number.isNaN(publishedAt)) continue;

    // Older stories say nothing useful about a company's current position.
    if (Date.now() - publishedAt > 45 * 24 * 60 * 60 * 1000) continue;

    const title = stripTags(rawTitle);
    if (!title) continue;

    const dedupeKey = normalizeTitle(title);
    if (!dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const sourceUrl = attributeOf(item, 'source', 'url');
    const sourceTag = tagOf(item, 'source');
    const source = stripTags(sourceTag ?? '') || (sourceUrl ? new URL(sourceUrl).hostname : 'Unknown source');
    if (isSocialSource(source, sourceUrl)) continue;

    // Google News repeats the publisher at the end of the headline, and the
    // card prints the publisher again on the line below. Printing the same word
    // twice on one row looks like a parsing fault.
    const titleWithoutSource = title.replace(new RegExp(`\\s*[-–—]\\s*${escapeRegExp(source)}\\s*$`, 'i'), '');

    // The feed is the English India edition and the tone lexicon is English. A
    // source named in another script ("شبكة تواصل الإخبارية") is not one a
    // reader here can weigh, and a headline in another script cannot be scored.
    if (!isMostlyLatin(source) || !isMostlyLatin(titleWithoutSource || title)) continue;

    articles.push({
      title: titleWithoutSource || title,
      link: stripTags(link),
      source,
      pubDate: new Date(publishedAt).toISOString(),
    });
  }

  return articles;
}

/**
 * Whether Latin letters at least match the letters of every other script in
 * `text`. Vowel signs count with their script ("शेयर" is four characters of
 * Devanagari, not three). Digits, symbols, punctuation and accents carry no
 * script, so "9to5Mac", "₹1,330 crore" and "Économie" pass, and so does a
 * text with no letters at all.
 */
export function isMostlyLatin(text: string): boolean {
  let latin = 0;
  let other = 0;
  for (const character of text) {
    if (!/[\p{L}\p{M}]/u.test(character)) continue;
    if (/\p{Script=Latin}/u.test(character)) latin += 1;
    else if (!/[\p{Script=Common}\p{Script=Inherited}]/u.test(character)) other += 1;
  }
  return latin >= other;
}

/** A cut-off title must share at least this many leading words with the full one. */
const CUT_OFF_MIN_WORDS = 6;
/** Same-publisher pages this close together and this alike are one story. */
const NEAR_DUPLICATE_WINDOW_MS = 48 * 60 * 60 * 1000;
const NEAR_DUPLICATE_SHARED_WORDS = 0.75;
/** Shorter titles share most of their words by chance ("ITC shares rise 2%"). */
const NEAR_DUPLICATE_MIN_WORDS = 6;

const ELLIPSIS = /\s*(?:\.\.\.|…)\s*$/;
const TRAILING_SEGMENT = /^(.*\S)\s+[-–—|]\s+([^-–—|]+?)\s*$/;

interface DedupeEntry {
  article: ParsedArticle;
  words: string[];
  key: string;
  cutOff: boolean;
  /** The title carried another publisher's name after its own: a repost. */
  repost: boolean;
  at: number;
  source: string;
}

/**
 * Collapse copies of one story into one article (#65).
 *
 * - **Reposts.** A trailing " - <name>" is dropped from the key while <name> is
 *   another source in the same batch, so "<headline> - CNBC TV18" from an
 *   aggregator matches CNBC TV18's own copy, and the original is kept.
 * - **Cut-off copies.** A title ending in "..." is a copy of a longer title that
 *   starts with the same words (at least CUT_OFF_MIN_WORDS, not counting the
 *   last, which may be cut mid-word). The full one is kept.
 * - **Near-identical pages.** Same publisher, within 48 hours, and at least 75%
 *   of the shorter title's words shared: the newer page is kept. Never applied
 *   to short titles or to two headlines pointing in opposite directions.
 *
 * Returns the kept articles, newest first.
 */
export function dedupeArticles(articles: ParsedArticle[]): ParsedArticle[] {
  const sourceNames = new Set(articles.map((article) => normalizeTitle(article.source)).filter(Boolean));

  const entries: DedupeEntry[] = articles.map((article) => {
    let title = article.title;
    let repost = false;
    for (let match = title.match(TRAILING_SEGMENT); match; match = title.match(TRAILING_SEGMENT)) {
      if (!sourceNames.has(normalizeTitle(match[2]))) break;
      title = match[1];
      repost = true;
    }
    const cutOff = ELLIPSIS.test(title);
    const words = normalizeTitle(title.replace(ELLIPSIS, '')).split(' ').filter(Boolean);
    return {
      article,
      words,
      key: words.join(' '),
      cutOff,
      repost,
      at: Date.parse(article.pubDate),
      source: normalizeTitle(article.source),
    };
  });

  const startsWith = (words: string[], prefix: string[]) =>
    words.length > prefix.length && prefix.every((word, index) => words[index] === word);

  const isCutOffCopy = (entry: DedupeEntry) => {
    if (!entry.cutOff) return false;
    const prefix = entry.words.slice(0, -1);
    if (prefix.length < CUT_OFF_MIN_WORDS) return false;
    return entries.some(
      (other) =>
        other !== entry &&
        startsWith(other.words, prefix) &&
        (!other.cutOff || other.words.length > entry.words.length)
    );
  };

  // Originals before reposts, then newest first, so the first of each key wins.
  const candidates = entries
    .filter((entry) => entry.key && !isCutOffCopy(entry))
    .sort((a, b) => Number(a.repost) - Number(b.repost) || b.at - a.at);

  const byKey = new Map<string, DedupeEntry>();
  for (const entry of candidates) {
    if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  }

  const sharedShare = (a: string[], b: string[]) => {
    const left = new Set(a);
    const right = new Set(b);
    let shared = 0;
    for (const word of left) if (right.has(word)) shared += 1;
    return shared / Math.min(left.size, right.size);
  };

  const opposite = (a: DedupeEntry, b: DedupeEntry) =>
    Math.sign(scoreHeadline(a.article.title)) * Math.sign(scoreHeadline(b.article.title)) < 0;

  const kept: DedupeEntry[] = [];
  for (const entry of [...byKey.values()].sort((a, b) => b.at - a.at)) {
    const copy = kept.some(
      (other) =>
        entry.source !== '' &&
        other.source === entry.source &&
        Math.abs(other.at - entry.at) <= NEAR_DUPLICATE_WINDOW_MS &&
        Math.min(new Set(entry.words).size, new Set(other.words).size) >= NEAR_DUPLICATE_MIN_WORDS &&
        sharedShare(entry.words, other.words) >= NEAR_DUPLICATE_SHARED_WORDS &&
        !opposite(entry, other)
    );
    if (!copy) kept.push(entry);
  }

  return kept.map((entry) => entry.article);
}

function withoutCompanyNames(text: string, company: CompanyMatcherInput): string {
  const name = company.companyName ?? '';
  const aliases = [name, name.replace(LEGAL_SUFFIX, ''), ...(company.aliases ?? [])]
    .map((alias) => alias.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const alias of aliases) {
    const phrase = alias.split(/\s+/).map(escapeRegExp).join('\\s+');
    const pattern = new RegExp(`(?<![a-z0-9])${phrase}(?![a-z0-9])`, 'gi');
    // Use a neutral placeholder to preserve the scorer's three-word negation window.
    text = text.replace(pattern, ' company ');
  }
  return text;
}

/**
 * Score a headline on a -1 to 1 scale.
 *
 * Uses word boundaries so "surprise" does not score as "rise", and looks back
 * three words for a negator so the term is flipped rather than discounted.
 *
 * The score is the mean across the directional terms found, so a headline with
 * one mild positive and one mild negative nets to zero. That also means the
 * scale cannot express how strong a term is, only which way it points: a 2%
 * profit rise and a catastrophic collapse both saturate. Intensity is not
 * recoverable from a word list, and is not claimed here.
 */
export function scoreHeadline(headline: string, company?: CompanyMatcherInput | null): number {
  const text = company ? withoutCompanyNames(headline, company) : headline;
  let score = 0;
  let hits = 0;
  /** Ranges already scored by a phrase, so their words are not counted twice. */
  const claimed: [number, number][] = [];

  for (const { pattern, sign } of PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
      const start = match.index;
      if (claimed.some(([from, to]) => start >= from && start < to)) continue;
      const before = text
        .slice(Math.max(0, start - 40), start)
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean)
        .slice(-3);

      if (/^tanks?$/i.test(match[0]) && ['think', 'fuel', 'storage'].includes(before.at(-1) ?? '')) {
        continue;
      }
      claimed.push([start, start + match[0].length]);
      hits += 1;
      const negated = before.some((word) => NEGATORS.includes(word));
      score += negated ? -sign * NEGATED_WEIGHT : sign;
    }
  }

  if (hits === 0) return 0;
  return Math.max(-1, Math.min(1, score / hits));
}

export interface ToneReading {
  tone: 'positive' | 'negative' | 'neutral' | 'unknown';
  /** -1 to 1, shrunk toward zero when the sample is small. */
  score: number;
  articleCount: number;
  /** How many of the retrieved headlines carried a direction at all. */
  directionalCount: number;
  /**
   * The tone is neutral because too few headlines carried a direction, rather
   * than because the coverage pointed both ways. A reader cannot tell those
   * apart from the word, and they mean very different things.
   */
  thin: boolean;
  note: string;
}

/**
 * Summarise a set of scored headlines.
 *
 * Below MIN_ARTICLES_FOR_TONE the result is "unknown" rather than "neutral",
 * because "neutral" would read as "we checked and the news was balanced".
 *
 * Past that sample there is a second way to have no answer, and the original
 * code ran straight through it. Most headline language carries no direction at
 * all: an appointment, a filing, a bond issue, a price-prediction column.
 * Averaging those in alongside a couple of genuinely directional headlines
 * pulled the mean to near zero and reported neutral, implying the coverage had
 * been read and found balanced when in practice two articles out of eight had
 * said anything. The direction is therefore taken from the headlines that carry
 * one, and only once at least three of them do.
 */
export function summariseTone(scores: number[], articleCount: number): ToneReading {
  if (articleCount === 0) {
    return {
      tone: 'unknown',
      score: 0,
      articleCount: 0,
      directionalCount: 0,
      thin: false,
      note: 'No articles were retrieved, so no news tone is reported. That is missing data, not a neutral reading.',
    };
  }

  if (articleCount < MIN_ARTICLES_FOR_TONE) {
    return {
      tone: 'unknown',
      score: 0,
      articleCount,
      directionalCount: scores.filter((score) => score !== 0).length,
      thin: false,
      note: `Only ${articleCount} article${articleCount === 1 ? '' : 's'} matched this company. That is too few to call a tone.`,
    };
  }

  const directional = scores.filter((score) => score !== 0);

  // Scores can arrive empty against a non-zero count, so the empty case is
  // checked before the threshold rather than relying on it.
  if (directional.length < MIN_DIRECTIONAL_FOR_TONE) {
    return {
      tone: 'neutral',
      score: 0,
      articleCount,
      directionalCount: directional.length,
      thin: true,
      note: `Only ${directional.length} of ${articleCount} retrieved headlines carried a direction, which is too few to call a tone. That is thin coverage, not a balanced news picture.`,
    };
  }

  const mean = directional.reduce((total, value) => total + value, 0) / directional.length;
  // Shrink toward zero in proportion to how much directional evidence there is,
  // so a thin read cannot land as hard as a well-sampled one.
  const weight = Math.min(1, directional.length / MAX_ARTICLES);
  const adjusted = mean * weight;

  const tone = adjusted > 0.15 ? 'positive' : adjusted < -0.15 ? 'negative' : 'neutral';

  return {
    tone,
    score: adjusted,
    articleCount,
    directionalCount: directional.length,
    thin: false,
    note: `Tone is ${tone} across ${directional.length} of ${articleCount} retrieved headlines that carried a direction.`,
  };
}

export interface CompanyMatcherInput {
  symbol: string;
  companyName: string | null;
  aliases?: string[];
}

/**
 * Words that make a bare ticker meaningful. Several NSE tickers are ordinary
 * English words, so the ticker alone is not treated as proof that an article is
 * about the company.
 */
const MARKET_CONTEXT = new Set([
  'share', 'shares', 'stock', 'stocks', 'price', 'prices', 'rating', 'target',
  'brokerage', 'nse', 'bse', 'ltd', 'q1', 'q2', 'q3', 'q4', 'results',
  'crore', 'lakh', 'rupee', 'market', 'ipo', 'dividend', 'board', 'profit',
]);

/**
 * Exchange names are market context for a company, but not for each other:
 * "on NSE, BSE" names two trading venues, not BSE Ltd.
 */
const EXCHANGES = new Set(['nse', 'bse']);

const LEGAL_SUFFIX = /\s+(limited|ltd\.?|private|pvt\.?)\s*$/i;

function normalizeWords(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * True when the text is actually about this company.
 *
 * Matching is token-based on purpose. A substring test made the ticker "LT"
 * match the "lt" inside "result", and "IDEA" match the English word "idea".
 *
 * A company can also have a single-word short name that is an ordinary English
 * word. "Reliance" is a case in point: requiring only that the word appear put
 * an article about Korean pop acts into a Reliance Industries feed, because
 * "heavy reliance on" is idiomatic English. So a one-word name is accepted
 * only when a market word sits directly beside it, or when it opens the
 * headline and is followed by what the company did (`opensAsSubject`). A
 * multi-word company name is distinctive enough to stand alone.
 *
 * This deliberately favours precision over recall: an article about the company
 * is occasionally dropped, but an article that is not about the company never
 * appears, and a news panel is judged on what it wrongly shows.
 */
/**
 * A ticker written with a foreign exchange, as in "Tecsys (TSX:TCS)" or
 * "TCS.TO". NSE and BSE are deliberately absent: "NSE: TCS" is this company.
 */
const FOREIGN_EXCHANGE_PREFIX =
  /\b(?:TSXV?|TSX-V|NYSE(?:\s+(?:American|Arca))?|NASDAQ(?:GS|GM|CM)?|AMEX|OTC(?:QX|QB|MKTS)?|LSE|LON|AIM|ASX|NZX|CSE|NEO|HKEX|HKG|SGX|TYO|KRX|KOSDAQ|JSE|SIX|ETR|XETRA|FRA|EPA|AMS|BIT|BME|STO|OSL|CPH|HEL|WSE|TASE|SET|IDX|KLSE|BMV|BVMF)\s*:\s*[A-Z0-9][A-Z0-9.-]*/gi;
const FOREIGN_LISTING_SUFFIX =
  /\b[A-Z0-9]{1,10}\.(?:TO|V|CN|NE|L|AX|NZ|HK|SI|T|KS|KQ|JO|SW|DE|F|PA|AS|MI|MC|ST|OL|CO|HE|WA|TA|BK|JK|KL|MX|SA)\b/g;

/**
 * Remove tickers listed on foreign exchanges before matching. Several NSE
 * tickers are also tickers abroad: TCS is Tecsys on the Toronto exchange, and
 * "Tecsys Inc. (TSX:TCS) shares rise" would otherwise read as TCS news.
 */
export function withoutForeignTickers(text: string): string {
  return text.replace(FOREIGN_EXCHANGE_PREFIX, ' ').replace(FOREIGN_LISTING_SUFFIX, ' ');
}

/**
 * What a company does in a headline. Looked up only straight after a one-word
 * name that opens the headline, so "Titan raises ₹2,275 crore" counts and
 * "Titan Minerals raises" does not.
 *
 * What brokers do is left out on purpose: in "Kotak upgrades", the news is
 * about the company upgraded.
 */
const ACTIONS = new Set(
  (
    'to will may plans eyes sees says expects warns seeks aims targets reports posts logs clocks records registers ' +
    'announces declares unveils launches introduces rolls opens starts begins resumes halts stops suspends shuts closes ' +
    'wins bags secures gets receives lands loses misses beats tops hits crosses touches nears overtakes surpasses becomes ' +
    'gains rises jumps surges soars rallies climbs advances rebounds recovers falls drops slips slides sinks slumps dips ' +
    'plunges tumbles crashes sheds declines eases ends settles trades extends snaps holds shares stock ' +
    'buys sells acquires merges invests raises cuts hikes lowers trims doubles triples boosts lifts expands adds builds ' +
    'sets completes finishes signs inks joins partners ties teams agrees approves allots issues redeems repays ' +
    'appoints names hires elevates promotes sacks fires faces files moves appeals challenges denies clarifies responds ' +
    'recalls withdraws scraps exits enters replaces returns spends pays earns swaps transfers converts completes ' +
    'schedules hosts attends updates informs intimates discloses submits revives restructures demerges renames in q1 q2 q3 q4'
  ).split(' ')
);

/**
 * One-word names that a headline also uses for someone else: a business group,
 * a broker or a foreign parent. These still need a market word beside them.
 */
const SHARED_NAMES = new Set(
  (
    'adani apollo axis bajaj bharti birla bosch coastal delta godrej hcl hdfc hero icici jai jindal kotak lohia ' +
    'mahindra mazda midwest minda nestle odyssey pfizer sanofi siemens swan symphony tata urban welspun zee'
  ).split(' ')
);

/** Name endings a headline leaves off: "Titan" for Titan Company. */
const DROPPED_ENDING = /\s+(company|industries|corporation|enterprises|india)$/i;

/**
 * True when the headline opens with a one-word name and says what the company
 * did: "NTPC slips Tuesday", "Titan to raise ₹2,500 crore", "Trent's exit".
 */
function opensAsSubject(text: string, input: CompanyMatcherInput): boolean {
  const opening = /^\W*([A-Za-z0-9&-]+)(['’]s\b|\s*[,:]|\s+([A-Za-z0-9]+))/.exec(text);
  if (!opening) return false;
  const [, name, follows, next] = opening;
  // Short names are acronyms or tickers: IDEA is a company, "Idea" is a word.
  if (!/^[A-Z]/.test(name) || (name.length <= 4 && name !== name.toUpperCase())) return false;

  const word = name.toLowerCase();
  const ticker = input.symbol.replace(/\.NS$/i, '').toLowerCase();
  const legalName = normalizeWords((input.companyName ?? '').replace(LEGAL_SUFFIX, ''));
  const names = [legalName.replace(DROPPED_ENDING, ''), ...(input.aliases ?? []).map(normalizeWords)];
  if (!names.includes(word) && word !== ticker) return false;
  if (SHARED_NAMES.has(word)) return false;

  return next === undefined ? /['’,:]/.test(follows) : ACTIONS.has(next.toLowerCase());
}

export function matchesCompany(text: string, input: CompanyMatcherInput): boolean {
  const words = normalizeWords(withoutForeignTickers(text)).split(' ').filter(Boolean);
  if (words.length === 0) return false;

  const hasAdjacentMarketContext = (index: number): boolean => {
    for (const offset of [-1, 1]) {
      const neighbour = words[index + offset];
      if (!neighbour || !MARKET_CONTEXT.has(neighbour)) continue;
      if (EXCHANGES.has(words[index]) && EXCHANGES.has(neighbour)) continue;
      return true;
    }
    return false;
  };

  const phraseMatches = (phrase: string): boolean => {
    const normalized = normalizeWords(phrase);
    if (normalized.length < 3) return false;

    const parts = normalized.split(' ');
    if (parts.length >= 2) {
      return ` ${words.join(' ')} `.includes(` ${normalized} `);
    }

    const index = words.indexOf(parts[0]);
    return index !== -1 && hasAdjacentMarketContext(index);
  };

  if (input.companyName) {
    const withoutSuffix = input.companyName.replace(LEGAL_SUFFIX, '').trim();
    if (withoutSuffix.length >= 3 && phraseMatches(withoutSuffix)) return true;
  }
  if ((input.aliases ?? []).some(phraseMatches)) return true;
  if (opensAsSubject(withoutForeignTickers(text), input)) return true;

  // The ticker is a stronger signal than a name substring, so it gets first
  // refusal, but it is still held to the same rule: a market word has to sit
  // beside it, or the match is a coincidence of vocabulary.
  const ticker = input.symbol.replace(/\.NS$/i, '').toLowerCase();
  if (ticker.length < 2) return false;
  const tickerIndex = words.indexOf(ticker);
  return tickerIndex !== -1 && hasAdjacentMarketContext(tickerIndex);
}

/** Words that make the company just before them the headline's subject. */
const STOCK_WORDS = new Set(['share', 'shares', 'stock', 'stocks', 'scrip']);

interface ListedPhrase {
  symbol: string;
  words: string[];
}

let listedPhrasesByFirstWord: Map<string, ListedPhrase[]> | null = null;

/**
 * First words too general to stand for one company in a two-word short name:
 * "The Indian …", "Life Insurance …", "National …".
 */
const GENERIC_FIRST_WORDS = new Set([
  'the', 'indian', 'india', 'national', 'life', 'general', 'global', 'new', 'united', 'first',
  'great', 'central', 'state', 'power', 'bank', 'oil', 'gas', 'steel', 'home', 'small', 'asian',
]);
const CONNECTOR_WORDS = new Set(['of', 'and', 'for', 'in', 'on', 'the']);

/**
 * Every listed company's names of two words or more, by first word: its name
 * without "Limited", its multi-word aliases, and the first two words of a
 * longer name, which is how headlines write it ("Happiest Minds" for Happiest
 * Minds Technologies) unless those words are generic. Single words are left
 * out, because "Reliance" or "Titan" are also ordinary words.
 */
function listedPhrases(): Map<string, ListedPhrase[]> {
  if (listedPhrasesByFirstWord) return listedPhrasesByFirstWord;
  const byFirstWord = new Map<string, ListedPhrase[]>();
  for (const entry of stocks as { symbol: string; name: string; aliases?: string[] }[]) {
    const fullName = normalizeWords(entry.name.replace(LEGAL_SUFFIX, ''));
    const nameWords = fullName.split(' ');
    const shortName =
      nameWords.length >= 3 && !GENERIC_FIRST_WORDS.has(nameWords[0]) && !CONNECTOR_WORDS.has(nameWords[1])
        ? nameWords.slice(0, 2).join(' ')
        : '';
    const names = new Set(
      [fullName, shortName, ...(entry.aliases ?? []).map(normalizeWords)].filter(
        (phrase) => phrase.split(' ').length >= 2
      )
    );
    for (const phrase of names) {
      const words = phrase.split(' ');
      const list = byFirstWord.get(words[0]) ?? [];
      list.push({ symbol: entry.symbol.replace(/\.NS$/i, '').toUpperCase(), words });
      byFirstWord.set(words[0], list);
    }
  }
  listedPhrasesByFirstWord = byFirstWord;
  return byFirstWord;
}

/** Where `phrase` starts in `words`, or -1. */
function indexOfPhrase(words: string[], phrase: string[]): number {
  for (let index = 0; index + phrase.length <= words.length; index += 1) {
    if (phrase.every((word, offset) => words[index + offset] === word)) return index;
  }
  return -1;
}

/**
 * True when a headline that mentions this company is really about another
 * listed company.
 *
 * "Happiest Minds shares fall after ₹1,330 crore ITC deal" names ITC (beside
 * "crore"), but the fall is Happiest Minds'. Counted for ITC, it pulled ITC's
 * tone down. The rule: another listed company is named before this one, and
 * this one is not itself the subject of a share move ("ITC shares", "ITC
 * stock"). Then the headline is left out of this company's news and tone.
 *
 * "ITC share price gains, Happiest Minds falls" stays: ITC comes first. A
 * company named at the same position as a longer one ("ITC Hotels" for ITC)
 * is not "before" it.
 */
export function aboutAnotherCompany(text: string, input: CompanyMatcherInput): boolean {
  const words = normalizeWords(withoutForeignTickers(text)).split(' ').filter(Boolean);
  if (words.length === 0) return false;

  const ownSymbol = input.symbol.replace(/\.NS$/i, '').toUpperCase();
  const ownPhrases = [
    input.companyName ? input.companyName.replace(LEGAL_SUFFIX, '') : '',
    ...(input.aliases ?? []),
    ownSymbol,
  ]
    .map(normalizeWords)
    .filter(Boolean);

  // Where this company is first named, and whether it is the subject there.
  let ownStart = -1;
  let ownEnd = -1;
  for (const phrase of ownPhrases) {
    const parts = phrase.split(' ');
    const index = indexOfPhrase(words, parts);
    if (index !== -1 && (ownStart === -1 || index < ownStart)) {
      ownStart = index;
      ownEnd = index + parts.length;
    }
  }
  if (ownStart === -1) return false;

  // "ITC shares", "ITC's shares", "ITC stock": this company is the subject.
  const next = words[ownEnd] === 's' ? words[ownEnd + 1] : words[ownEnd];
  if (next && STOCK_WORDS.has(next)) return false;

  const ownSet = new Set(ownPhrases);
  const phrases = listedPhrases();
  for (let index = 0; index < ownStart; index += 1) {
    for (const phrase of phrases.get(words[index]) ?? []) {
      if (phrase.symbol === ownSymbol || ownSet.has(phrase.words.join(' '))) continue;
      if (phrase.words.every((word, offset) => words[index + offset] === word)) return true;
    }
  }
  return false;
}

export type CompanyContext = CompanyMatcherInput | null;

/** What read the headlines. The word list stands in when the model cannot run. */
export type ToneMethod = 'model' | 'word-list';

/** Sets `sentimentScore` on each headline and says what did the reading. */
async function readTone(items: NewsItem[], context: CompanyContext): Promise<ToneMethod> {
  const directions = await readHeadlines(items.map((item) => item.title), companyNames(context));
  items.forEach((item, index) => {
    item.sentimentScore = directions ? directions[index] : scoreHeadline(item.title, context);
  });
  return directions ? 'model' : 'word-list';
}

/** Every name a headline may use for the company. */
export function companyNames(context: CompanyContext): string[] {
  if (!context) return [];
  const name = context.companyName ?? '';
  return [
    name,
    name.replace(LEGAL_SUFFIX, ''),
    context.symbol.replace(/\.(NS|BO)$/i, ''),
    ...(context.aliases ?? []),
  ].filter(Boolean);
}

type CachedNews = {
  items: NewsItem[];
  fetchedAt: string;
  warnings: string[];
  state: CompanyNewsResult['state'];
  /** Set when the tone was read from more headlines than are shown. */
  scores?: number[];
  toneMethod: ToneMethod;
};

// v7: entries cached before this can hold one story many times.
// v6: entries cached before this were read by the word list and do not say so.
// v5 dropped non-Latin sources and headlines about another company.
const newsCacheKey = (symbol: string) => `news_v7_${symbol.toUpperCase()}`;

function buildProvenance(params: {
  cacheHit: boolean;
  lastUpdated: string | null;
  confidenceLevel: ConfidenceLevel;
  warnings: string[];
}): Provenance {
  return {
    source: 'Google News RSS',
    cacheTTL: '1h',
    cacheHit: params.cacheHit,
    lastUpdated: params.lastUpdated,
    confidenceLevel: params.confidenceLevel,
    warnings: params.warnings.length ? params.warnings : undefined,
  };
}

/**
 * What to search for, in the order to try it. Headlines use a company's name far
 * more often than its ticker: on 23 December 2026 the name alone found eight
 * stories for every one of 51 companies.
 */
function buildQueries(context: CompanyContext): string[] {
  if (!context) {
    return ['(Sensex OR Nifty OR RBI OR rupee OR SEBI OR FII OR "crude oil") India when:2d'];
  }

  const ticker = context.symbol.replace(/\.NS$/i, '');
  const name = context.companyName
    ? context.companyName.replace(/\s+(Limited|Ltd\.?|Private)\.?$/i, '').trim()
    : null;

  return [...(name && name !== ticker ? [`"${name}"`] : []), `"${ticker}" stock`];
}

async function fetchQuery(query: string): Promise<ParsedArticle[]> {
  const url = `${GOOGLE_NEWS_ENDPOINT}?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;

  try {
    const response = await askProvider('google-news', url, { headers: { 'User-Agent': UA } }, REQUEST_TIMEOUT_MS);
    if (!response.ok) {
      throw new Error(`Google News returned HTTP ${response.status}`);
    }

    increment('finalysis_upstream_requests_total', { provider: 'news', result: 'success' });
    return parseRssFeed(response.text);
  } catch (error) {
    increment('finalysis_upstream_requests_total', {
      provider: 'news',
      result: error instanceof Error && error.name === 'RateLimited' ? 'rate_limited' : 'error',
    });
    throw error;
  }
}

/**
 * Headlines that tell the reader what to trade or guess the next session, and
 * calendar filler. Fin-alysis gives no advice, so it passes on nobody else's.
 */
const NOT_MARKET_NEWS =
  /\b(predictions?|forecasts?|outlook|trade setup|key levels|price targets?|target price|stocks? to (?:buy|sell|watch)|buy or sell|should you|go (?:long|short)|top picks|multibaggers?|nfo|technical (?:view|analysis)|share price (?:today|live)|what to expect|bank holidays?)\b/i;
/** Names the index itself: the same fall is reported by every newsroom. */
const ABOUT_THE_INDEX = /\b(sensex|nifty|stock markets?|share market|dalal street|d-st)\b/i;
const MOST_INDEX_HEADLINES = 3;

/**
 * Choose market headlines worth reading, from a list that is newest first.
 *
 * `read` is what the tone is taken from: no trading tips, and one headline per
 * publisher, so each newsroom counts once. `shown` holds at most three about
 * the index move itself, so one bad afternoon does not fill the list.
 */
export function pickMarketHeadlines(items: NewsItem[]): { read: NewsItem[]; shown: NewsItem[] } {
  const publishers = new Set<string>();
  const read = items.filter((item) => {
    const publisher = item.source.toLowerCase();
    if (NOT_MARKET_NEWS.test(item.title) || publishers.has(publisher)) return false;
    publishers.add(publisher);
    return true;
  });
  let aboutIndex = 0;
  const shown = read.filter((item) => {
    if (!ABOUT_THE_INDEX.test(item.title)) return true;
    aboutIndex += 1;
    return aboutIndex <= MOST_INDEX_HEADLINES;
  });
  return { read, shown };
}

export interface CompanyNewsResult {
  items: NewsItem[];
  state: 'ok' | 'empty' | 'unavailable';
  tone: ToneReading;
  toneMethod: ToneMethod;
  /** An older reading, answered while a new one is fetched. Worth asking again soon. */
  beingReplaced: boolean;
  provenance: Provenance;
}

/** The articles about this company, or about the market, newest first. */
function collectNews(articles: ParsedArticle[], context: CompanyContext): NewsItem[] {
  // Every search's results together, before the cut to MAX_ARTICLES, so a slot
  // freed by a copy goes to a real story. Headline only: a publisher's name
  // ("NDTV Profit", "Zee Business") says nothing about who the story is about.
  return dedupeArticles(articles)
    .filter(
      (article) =>
        !context || (matchesCompany(article.title, context) && !aboutAnotherCompany(article.title, context))
    )
    .map((article) => ({
      id: stableId(article.link || article.title),
      title: article.title,
      link: article.link,
      pubDate: article.pubDate,
      source: article.source,
      synthetic: false,
    }))
    // Sorted before truncating, otherwise the articles kept are whichever the
    // feed happened to return first rather than the most recent.
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
}

/** Search Google News, choose the headlines, and read their tone. */
async function readNews(context: CompanyContext): Promise<CachedNews> {
  const warnings: string[] = [];
  let articles: ParsedArticle[] = [];
  let answered = false;
  let market: ReturnType<typeof pickMarketHeadlines> | null = null;
  let items: NewsItem[] = [];

  // One search at a time, and the next only when this one left places empty.
  // Google News refused one of two sent together, for a page it did not need.
  for (const query of buildQueries(context)) {
    try {
      articles = articles.concat(await fetchQuery(query));
      answered = true;
    } catch (error) {
      console.warn(logDetail('news', error));
      warnings.push(describeOutage('news', error));
      continue;
    }

    const collected = collectNews(articles, context);
    market = context ? null : pickMarketHeadlines(collected);
    items = (market?.shown ?? oneHeadlinePerStory(collected, companyNames(context))).slice(0, MAX_ARTICLES);
    if (items.length >= MAX_ARTICLES) break;
  }
  // A search that failed is worth saying only when the list is short for it.
  if (items.length >= MAX_ARTICLES) warnings.length = 0;

  // `shown` holds the same objects as `read`, so reading those covers both.
  const counted = market?.read ?? items;
  const toneMethod = await readTone(counted, context);
  const scores = counted
    .map((item) => item.sentimentScore)
    .filter((score): score is number => typeof score === 'number');

  return {
    items,
    fetchedAt: new Date().toISOString(),
    warnings,
    state: items.length > 0 ? 'ok' : answered ? 'empty' : 'unavailable',
    scores: market ? scores : undefined,
    toneMethod,
  };
}

/** Everyone who wants the same headlines at the same moment shares one search. */
const readOnce = (context: CompanyContext) =>
  cache.dedupe(newsCacheKey(context?.symbol ?? 'market'), () => readNews(context));

/** A full list, read by the model. Anything less is tried again, not shared. */
const isComplete = (news: CachedNews) =>
  news.state === 'ok' && news.warnings.length === 0 && news.toneMethod === 'model';

const readShared = {
  company: sharedAcrossServers('news_company_v1', NEWS_TTL_MS / 1000, readOnce, isComplete),
  market: sharedAcrossServers('news_market_v1', MARKET_NEWS_TTL_MS / 1000, readOnce, isComplete),
};

function answer(news: CachedNews, cacheHit: boolean, beingReplaced = false): CompanyNewsResult {
  const scores =
    news.scores ??
    news.items.map((item) => item.sentimentScore).filter((score): score is number => typeof score === 'number');

  return {
    items: news.items,
    state: news.state,
    tone: summariseTone(scores, scores.length),
    toneMethod: news.toneMethod,
    beingReplaced,
    provenance: buildProvenance({
      cacheHit,
      lastUpdated: news.fetchedAt,
      confidenceLevel: cacheHit ? 'medium' : news.items.length === 0 ? 'unavailable' : 'high',
      // Only what went wrong when the headlines were read. An answer from the
      // cache is not a failure.
      warnings: news.warnings,
    }),
  };
}

/** The same headlines, with a sentence saying they are not new. */
const notRefreshed = (news: CachedNews): CachedNews => ({
  ...news,
  warnings: [`Headlines could not be refreshed. These were read on ${formatExchangeDateTime(news.fetchedAt)}.`],
});

/**
 * Recent articles about a company, or about the market when none is given.
 *
 * Headlines already read are never given up for an outage: this server's own
 * copy is tried first, then the one all servers share, then Google News.
 */
export async function getNews(context: CompanyContext): Promise<CompanyNewsResult> {
  const key = newsCacheKey(context?.symbol ?? 'market');
  const ttl = context ? NEWS_TTL_MS : MARKET_NEWS_TTL_MS;

  const cached = cache.getEntry<CachedNews>(key);
  increment('finalysis_cache_events_total', { cache: 'news', event: cached ? 'hit' : 'miss' });
  if (cached) return answer(cached.data, true, cached.ttl === NEWS_REPLACED_TTL_MS);

  const last = cache.getStale<CachedNews>(key)?.data;
  const askedAt = Date.now();
  let news = await readShared[context ? 'company' : 'market'](context);
  let ageMs = askedAt - Date.parse(news.fetchedAt);

  if (ageMs > NEWS_TOO_OLD_MS) {
    const fresh = await readOnce(context);
    news = fresh.items.length > 0 ? fresh : notRefreshed(news);
    ageMs = 0;
  } else if (news.state === 'unavailable' && last && last.items.length > 0) {
    news = notRefreshed(last);
  }

  if (news.items.length === 0) {
    increment('finalysis_degraded_responses_total', { reason: 'news_unavailable' });
  }

  const beingReplaced = ageMs > ttl;
  cache.set(
    key,
    news,
    beingReplaced
      ? NEWS_REPLACED_TTL_MS
      : // Cache misses too, briefly, so an uncovered symbol cannot fan out requests.
        news.items.length === 0 || Date.parse(news.fetchedAt) < askedAt - ttl
        ? NEWS_EMPTY_TTL_MS
        : ttl,
    { staleTtl: NEWS_STALE_TTL_MS }
  );
  return answer(news, Date.parse(news.fetchedAt) < askedAt, beingReplaced);
}
