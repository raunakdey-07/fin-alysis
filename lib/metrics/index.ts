/**
 * Explainable screening metrics.
 *
 * Two rules govern everything here:
 *
 * 1. An input the provider did not disclose is null. It is never rounded to a
 *    neutral contribution, because a neutral contribution is indistinguishable
 *    from a real, unremarkable reading once it reaches the page.
 * 2. A score is only produced when there is at least one real input. The share
 *    of inputs that were actually available travels with the score so the UI
 *    can say how much weight is behind it.
 */

import { StockFundamentals, StockPrice } from '@/types';

export type SectorProfileKey =
  | 'banking'
  | 'technology'
  | 'consumer'
  | 'pharma'
  | 'capital'
  | 'energy'
  | 'metals'
  | 'capitalMarkets'
  | 'telecom'
  | 'media'
  | 'chemicals'
  | 'realty'
  | 'textiles'
  | 'general';

export interface SectorProfile {
  key: SectorProfileKey;
  label: string;
  peLow: number;
  peFair: number;
  peHigh: number;
  pbLow: number;
  pbFair: number;
  pbHigh: number;
  roeStrong: number;
  roeHealthy: number;
  roeWeak: number;
  roceStrong: number;
  roceWeak: number;
  /** False where ROCE is not a meaningful measure, such as lenders. Scored when omitted. */
  scoresRoce?: boolean;
}

/**
 * Where the bands come from.
 *
 * P/E and P/B: the sector's own NSE index. NSE publishes both figures for every
 * index each day (archives.nseindia.com/content/indices/ind_close_all_DDMMYYYY.csv).
 * The values below are the middle ones of six dates between 31 October 2025 and
 * 24 December 2026, because one day can mislead: Nifty Pharma went from 34 to 51.
 * tests/band-evidence.test.ts holds all six, and fails if a value here differs.
 *
 * The bands lie around those values with one spacing for every sector: a P/E is low
 * under 0.7 times the index's, fair up to 1.65 times, and very high over 2.6 times.
 * For a P/B it is 0.65, 1.95 and 3.25. The spacing is a judgement, not a finding.
 */
const SPACING = { pe: [0.7, 1.65, 2.6], pb: [0.65, 1.95, 3.25] } as const;

function around(pe: number, pb: number) {
  const [peLow, peFair, peHigh] = SPACING.pe.map((times) => Math.round(pe * times));
  const [pbLow, pbFair, pbHigh] = SPACING.pb.map((times) => Math.round(pb * times * 10) / 10);
  return { peLow, peFair, peHigh, pbLow, pbFair, pbHigh };
}

/**
 * Return bands, the same for most sectors: what equity costs does not depend on the
 * sector, so a 10% ROE is no better in textiles than anywhere else. An index's P/B
 * divided by its P/E is its ROE. For the Nifty 500 that is 15%, inside the band
 * "high". Three sectors need little capital and earn clearly more than that, so
 * these bands would call an ordinary company in them very high. They get their own,
 * around the ROE of their index. NSE publishes no ROCE, so those bands are a
 * judgement, set a little under the ones for ROE.
 */
const RETURNS = { roeStrong: 18, roeHealthy: 12, roeWeak: 8, roceStrong: 15, roceWeak: 10 };
/** IT earns 27% and capital markets 27%. */
const CAPITAL_LIGHT_RETURNS = { roeStrong: 30, roeHealthy: 20, roeWeak: 14, roceStrong: 26, roceWeak: 18 };
/** Nifty India Consumption earns 19%. */
const CONSUMER_RETURNS = { roeStrong: 22, roeHealthy: 15, roeWeak: 10, roceStrong: 20, roceWeak: 12 };

const NIFTY_500 = { pe: 23.2, pb: 3.47 };

const SECTOR_PROFILES: Record<SectorProfileKey, SectorProfile> = {
  banking: {
    // Nifty Financial Services: banks, other lenders and insurers.
    key: 'banking', label: 'Banking & Financials',
    ...around(16.7, 2.68), ...RETURNS,
    // A lender's capital is mostly borrowed money, so ROCE says little and sits
    // near 6-8% for nearly every bank. Scoring it penalised the whole sector.
    scoresRoce: false,
  },
  technology: {
    // Nifty IT.
    key: 'technology', label: 'Technology',
    ...around(20.1, 5.61), ...CAPITAL_LIGHT_RETURNS,
  },
  consumer: {
    // Nifty India Consumption, which like this sector goes beyond packaged goods.
    // Nifty FMCG is close: 34.9 and 8.61.
    key: 'consumer', label: 'Consumer & FMCG',
    ...around(38.8, 7.51), ...CONSUMER_RETURNS,
  },
  pharma: {
    // Nifty Healthcare: drug makers and hospitals.
    key: 'pharma', label: 'Pharma & Healthcare',
    ...around(41, 5.52), ...RETURNS,
  },
  capital: {
    // No index covers all of it, so the middle one of five that each cover a part:
    // Capital Goods, Auto, Cement, Construction, and Transportation & Logistics.
    key: 'capital', label: 'Industrials & Capital Goods',
    ...around(29.8, 4.46), ...RETURNS,
  },
  energy: {
    // Nifty Energy.
    key: 'energy', label: 'Energy & Utilities',
    ...around(14.9, 2.28), ...RETURNS,
  },
  metals: {
    // Nifty Metal.
    key: 'metals', label: 'Metals & Mining',
    ...around(18.3, 2.71), ...RETURNS,
  },
  capitalMarkets: {
    // Nifty Capital Markets: exchanges, depositories, AMCs, brokers and rating
    // agencies. They earn fees on little capital, so on bank bands every one of
    // them read as expensive.
    key: 'capitalMarkets', label: 'Capital Markets',
    ...around(45.2, 12.12), ...CAPITAL_LIGHT_RETURNS,
  },
  telecom: {
    // The P/B of Nifty Telecommunications. Its P/E (14.0) is flattered by one-off
    // gains, so 32 is an estimate for the industry; Bharti Airtel trades near 40.
    key: 'telecom', label: 'Telecom',
    ...around(32, 7.85), ...RETURNS,
  },
  media: {
    // Nifty Media.
    key: 'media', label: 'Media & Entertainment',
    ...around(37.2, 1.65), ...RETURNS,
  },
  chemicals: {
    // Nifty Chemicals.
    key: 'chemicals', label: 'Chemicals',
    ...around(40.7, 4.11), ...RETURNS,
  },
  realty: {
    // Nifty Realty.
    key: 'realty', label: 'Real Estate',
    ...around(37.3, 3.9), ...RETURNS,
  },
  textiles: {
    // NSE has no textiles index. 32 is an estimate for the listed industry, and
    // the P/B is the Nifty 500's.
    key: 'textiles', label: 'Textiles & Apparel',
    ...around(32, NIFTY_500.pb), ...RETURNS,
  },
  general: {
    // Nifty 500.
    // No "the": the label is used inside "below the X band" and "the X bands",
    // and "the the general market bands" reached the page.
    key: 'general', label: 'general market',
    ...around(NIFTY_500.pe, NIFTY_500.pb), ...RETURNS,
  },
};

type KeywordRule = SectorProfileKey;

/**
 * Keywords per sector. Short keywords are matched against a whole word so that
 * "Capital Goods" is not classified as "IT" by the letters inside "capital",
 * and longer ones match inside a word so "pharmaceuticals" still hits "pharma".
 */
const SECTOR_KEYWORDS: Record<KeywordRule, string[]> = {
  banking: ['bank', 'banking', 'financial', 'finance', 'insurance', 'nbfc', 'stockbroking', 'broking'],
  technology: ['technology', 'software', 'internet', 'computer', 'it'],
  consumer: ['consumer', 'fmcg', 'retail', 'food', 'hotel', 'beverage', 'tobacco', 'personal care'],
  pharma: ['pharma', 'healthcare', 'hospital', 'biotech', 'therapeutic', 'laborator'],
  capital: [
    'capital', 'capital goods', 'industrial', 'engineering', 'construction',
    'infrastructure', 'machinery', 'defence', 'auto', 'transport', 'cement', 'electrical',
  ],
  energy: ['energy', 'power', 'oil', 'gas', 'fuel', 'utility', 'utilities', 'refinery', 'electricity'],
  // Cement is a building material, scored with capital goods above.
  metals: ['metal', 'steel', 'mining', 'aluminium', 'zinc', 'copper', 'alloy'],
  capitalMarkets: [],
  telecom: ['telecom'],
  media: ['media', 'entertainment', 'broadcast', 'publication', 'publishing', 'film'],
  chemicals: ['chemical', 'fertiliser', 'fertilizer', 'pesticide', 'paint'],
  realty: ['realty', 'real estate', 'residential'],
  textiles: ['textile', 'apparel', 'garment', 'yarn'],
  general: [],
};

const SHORT_KEYWORD_LIMIT = 4;

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function keywordMatches(tokens: string[], joined: string, keyword: string): boolean {
  if (keyword.includes(' ')) return joined.includes(keyword);
  if (keyword.length <= SHORT_KEYWORD_LIMIT) {
    return tokens.includes(keyword);
  }
  return tokens.some((token) => token.includes(keyword));
}

/**
 * Industries whose bands differ from the rest of their sector.
 *
 * The bundled stock list files companies into about a dozen sectors, and a
 * sector is too coarse in a few places: "Telecom & Media" holds Bharti Airtel
 * and Zee, and "Banking & Financial Services" holds banks and stock exchanges.
 * The industry (NSE's basic industry, as Screener.in and the list both name it)
 * settles those. Checked in order, before the sector.
 */
const INDUSTRY_RULES: [SectorProfileKey, RegExp][] = [
  [
    'capitalMarkets',
    /\b(?:exchange and data platform|depositories|asset management|stockbroking|capital market|ratings|financial products distributor)\b/,
  ],
  ['telecom', /\btelecom/],
  ['media', /\b(?:media|entertainment|broadcasting|film production|publication|e-learning)\b/],
  ['realty', /\b(?:residential|real estate)\b/],
];

/** The stock list's sectors, by name. Agriculture and Other keep the general bands. */
const LISTED_SECTORS: Record<string, SectorProfileKey> = {
  'banking & financial services': 'banking',
  'information technology': 'technology',
  'fmcg & consumer': 'consumer',
  'pharma & healthcare': 'pharma',
  'infrastructure & industrials': 'capital',
  'auto & mobility': 'capital',
  'energy & utilities': 'energy',
  'metals & mining': 'metals',
  'chemicals': 'chemicals',
  'real estate': 'realty',
  'telecom & media': 'telecom',
  'textiles & apparel': 'textiles',
};

/**
 * Choose valuation bands from the company's industry and sector.
 *
 * The sector is the broad classification ("Energy & Utilities", or a provider's
 * "Financial Services"); the industry is the narrow one ("Exchange and Data
 * Platform"). When neither is recognised we fall back to general-market bands
 * and say so, because silently scoring a bank on software multiples is the
 * error this avoids.
 */
export function inferSectorProfile(
  sector: string | null | undefined,
  industry?: string | null
): {
  profile: SectorProfile;
  recognised: boolean;
} {
  const recognise = (key: SectorProfileKey) => ({ profile: SECTOR_PROFILES[key], recognised: true });

  const industryText = (industry ?? '').toLowerCase();
  if (industryText) {
    for (const [key, pattern] of INDUSTRY_RULES) {
      if (pattern.test(industryText)) return recognise(key);
    }
  }

  const listed = LISTED_SECTORS[(sector ?? '').trim().toLowerCase()];
  if (listed) return recognise(listed);

  const tokens = tokenize(sector ?? '');
  const joined = tokens.join(' ');

  if (tokens.length > 0) {
    // A capital-markets business is a financial one, so it is checked first.
    if (tokens.includes('capital') && tokens.includes('markets')) {
      return recognise('capitalMarkets');
    }

    for (const [rule, keywords] of Object.entries(SECTOR_KEYWORDS)) {
      if (keywords.length === 0) continue;
      if (keywords.some((keyword) => keywordMatches(tokens, joined, keyword))) {
        return recognise(rule as SectorProfileKey);
      }
    }
  }

  return { profile: SECTOR_PROFILES.general, recognised: false };
}

/** Where a score sits against 50, the middle. It says nothing about the shares. */
export type ScoreVerdict = 'above' | 'middle' | 'below';

export interface MetricScore {
  /**
   * The screening score on a 0-100 scale, or null when the provider gave us
   * nothing to score. A null score is never replaced by a default.
   */
  score: number | null;
  verdict: ScoreVerdict | null;
  /** 0 to 1: share of the inputs that were actually available. */
  coverage: number;
  available: number;
  considered: number;
  /** One line per input that had a real value. */
  highlights: string[];
  /** One line per input the provider did not disclose. */
  missing: string[];
  /**
   * What each available input added to or took from the neutral 50. They sum
   * with it to the score, so the page can show the arithmetic, not just the
   * answer.
   */
  contributions: { label: string; delta: number }[];
}

/** The two lines every score is read against. */
export const ABOVE_FROM = 60;
export const MIDDLE_FROM = 40;
/** The neutral starting point every screening score is adjusted from. */
export const BASE_SCORE = 50;

interface Reading {
  delta: number;
  note: string;
}

interface InputSpec {
  label: string;
  value: number | null;
  read: (value: number) => Reading;
  /**
   * A reading for when the value is blank for a known reason. Screener leaves
   * P/E blank for a loss-maker and P/B and ROE blank on negative net worth.
   * Those blanks are information, not missing data, so they are read here
   * instead of being listed as "not published" (#28).
   */
  whenBlank?: () => Reading | null;
}

/**
 * Penalties for the blanks that are themselves a finding. Each matches the
 * worst band of its own figure: having no earnings is no cheaper than the
 * dearest P/E band, and having no equity is no better than the weakest ROE.
 */
const LOSS_MAKING_PE_DELTA = -18;
const NEGATIVE_EQUITY_PB_DELTA = -15;
const NEGATIVE_EQUITY_ROE_DELTA = -18;

/**
 * A P/E under this is not a bargain. A healthy company is never priced at two
 * years of earnings, so the year behind it holds a one-off gain, such as the
 * sale of a business, and the figure says nothing about value.
 */
export const ONE_OFF_PE_BELOW = 3;

/** The latest full year lost money. */
export function isLossMaking(fundamentals: Pick<StockFundamentals, 'eps'>): boolean {
  return fundamentals.eps !== null && Number.isFinite(fundamentals.eps) && fundamentals.eps < 0;
}

/** Liabilities exceed assets: book value per share is below zero. */
export function hasNegativeEquity(fundamentals: Pick<StockFundamentals, 'bookValue'>): boolean {
  return (
    fundamentals.bookValue !== null && Number.isFinite(fundamentals.bookValue) && fundamentals.bookValue < 0
  );
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function verdictFor(score: number): ScoreVerdict {
  if (score >= ABOVE_FROM) return 'above';
  if (score >= MIDDLE_FROM) return 'middle';
  return 'below';
}

/**
 * Combine available readings into a score.
 *
 * The neutral base is the reference point a real reading is measured against,
 * not a stand-in for a missing one. With nothing available there is nothing to
 * measure, so the score is null.
 */
function combine(specs: InputSpec[]): MetricScore {
  const highlights: string[] = [];
  const missing: string[] = [];
  const contributions: MetricScore['contributions'] = [];
  let total = BASE_SCORE;
  let available = 0;

  for (const spec of specs) {
    const hasValue = spec.value !== null && Number.isFinite(spec.value);
    const reading = hasValue ? spec.read(spec.value as number) : (spec.whenBlank?.() ?? null);
    if (reading === null) {
      missing.push(spec.label);
      continue;
    }
    available += 1;
    total += reading.delta;
    contributions.push({ label: spec.label, delta: reading.delta });
    highlights.push(reading.note);
  }

  const coverage = specs.length === 0 ? 0 : available / specs.length;

  if (available === 0) {
    return {
      score: null,
      verdict: null,
      coverage,
      available,
      considered: specs.length,
      highlights,
      missing,
      contributions,
    };
  }

  // The verdict is read off the number the card actually prints, not off the
  // raw total. They are the same value today only because every delta is a
  // whole number; the moment one is not, a total of 59.5 would print 60 on the
  // card and read "Around the middle" beside a 60 whose band starts at 60.
  const score = clamp(Math.round(total));

  return {
    score,
    verdict: verdictFor(score),
    coverage,
    available,
    considered: specs.length,
    highlights,
    missing,
    contributions,
  };
}

export function calculateValuationScore(
  fundamentals: StockFundamentals,
  profile: SectorProfile
): MetricScore {
  const lossMaking: Reading = {
    delta: LOSS_MAKING_PE_DELTA,
    note:
      fundamentals.eps !== null && fundamentals.eps < 0
        ? `Loss-making: the latest full year's EPS was ${fundamentals.eps.toFixed(2)}, so there are no earnings to support the price`
        : 'Loss-making: there are no earnings to support the price',
  };
  const negativeEquity: Reading = {
    delta: NEGATIVE_EQUITY_PB_DELTA,
    note:
      fundamentals.bookValue !== null && fundamentals.bookValue < 0
        ? `Net worth is negative (book value ${fundamentals.bookValue.toFixed(2)} a share), so the price is not backed by equity`
        : 'Net worth is negative, so the price is not backed by equity',
  };

  return combine([
    {
      label: 'P/E',
      value: fundamentals.peRatio,
      whenBlank: () => (isLossMaking(fundamentals) ? lossMaking : null),
      read: (value) => {
        if (value <= 0) return lossMaking;
        if (value < ONE_OFF_PE_BELOW) {
          return { delta: 0, note: `P/E is ${value.toFixed(2)}, too low to compare. The year's earnings probably include a one-off gain` };
        }
        if (value < profile.peLow) {
          return { delta: 15, note: `P/E is ${value.toFixed(2)}, below the ${profile.label} band of ${profile.peLow}` };
        }
        if (value <= profile.peFair) {
          return { delta: 0, note: `P/E is ${value.toFixed(2)}, within the ${profile.label} range` };
        }
        if (value <= profile.peHigh) {
          return { delta: -8, note: `P/E is ${value.toFixed(2)}, above the ${profile.label} band` };
        }
        return { delta: -18, note: `P/E is ${value.toFixed(2)}, well above the ${profile.label} band of ${profile.peHigh}` };
      },
    },
    {
      label: 'P/B',
      value: fundamentals.pbRatio,
      whenBlank: () => (hasNegativeEquity(fundamentals) ? negativeEquity : null),
      read: (value) => {
        if (value <= 0) return negativeEquity;
        if (value < profile.pbLow) {
          return { delta: 10, note: `P/B is ${value.toFixed(2)}, below the ${profile.label} band of ${profile.pbLow}` };
        }
        if (value <= profile.pbFair) {
          return { delta: 0, note: `P/B is ${value.toFixed(2)}, within the ${profile.label} range` };
        }
        if (value <= profile.pbHigh) {
          return { delta: -8, note: `P/B is ${value.toFixed(2)}, above the ${profile.label} band` };
        }
        return { delta: -15, note: `P/B is ${value.toFixed(2)}, well above the ${profile.label} band of ${profile.pbHigh}` };
      },
    },
  ]);
}

export function calculateBusinessQualityScore(
  fundamentals: StockFundamentals,
  profile: SectorProfile
): MetricScore {
  const negativeEquity = hasNegativeEquity(fundamentals);
  const specs: InputSpec[] = [
    {
      label: 'ROE',
      // On negative equity a loss over a negative denominator comes out as a
      // positive ROE. Never score that: read the negative equity instead.
      value: negativeEquity ? null : fundamentals.roe,
      whenBlank: () =>
        negativeEquity
          ? {
              delta: NEGATIVE_EQUITY_ROE_DELTA,
              note: 'Net worth is negative, so there is no equity to earn a return on, which is below any ROE band',
            }
          : null,
      read: (value) => {
        if (value >= profile.roeStrong) {
          return { delta: 18, note: `ROE is ${value.toFixed(1)}%, very high against the ${profile.label} band` };
        }
        if (value >= profile.roeHealthy) {
          return { delta: 8, note: `ROE is ${value.toFixed(1)}%, high against the ${profile.label} band` };
        }
        if (value < profile.roeWeak) {
          return { delta: -12, note: `ROE is ${value.toFixed(1)}%, low against the ${profile.label} band` };
        }
        return { delta: 0, note: `ROE is ${value.toFixed(1)}%, moderate against the ${profile.label} band` };
      },
    },
    {
      label: 'ROCE',
      value: fundamentals.roce,
      read: (value) => {
        if (value >= profile.roceStrong) {
          return { delta: 10, note: `ROCE is ${value.toFixed(1)}%, high against the ${profile.label} band` };
        }
        if (value < profile.roceWeak) {
          return { delta: -8, note: `ROCE is ${value.toFixed(1)}%, low against the ${profile.label} band` };
        }
        return { delta: 0, note: `ROCE is ${value.toFixed(1)}%` };
      },
    },
    {
      label: 'Dividend yield',
      value: fundamentals.dividendYield,
      read: (value) => ({
        delta: value > 2 ? 4 : 0,
        note:
          value > 2
            ? `Dividend yield is ${value.toFixed(2)}%, over 2%`
            : `Dividend yield is ${value.toFixed(2)}%`,
      }),
    },
  ];

  // Leave ROCE out entirely where it is not meaningful, so it neither moves the
  // score nor shows as a missing figure.
  return combine(profile.scoresRoce === false ? specs.filter((spec) => spec.label !== 'ROCE') : specs);
}

/** Raw market signals. Not a score: these are readings, not a judgement. */
export interface MarketSignals {
  dailyChangePercent: number | null;
  hasPrice: boolean;
  note: string;
}

export function readMarketSignals(price: StockPrice | null): MarketSignals {
  if (!price) {
    return {
      dailyChangePercent: null,
      hasPrice: false,
      note: 'No price was available, so there is no market signal to report.',
    };
  }

  if (price.changePercent === null) {
    return {
      dailyChangePercent: null,
      hasPrice: true,
      note: 'Price is available, but the provider did not report a session change for it.',
    };
  }

  const direction = price.changePercent > 0 ? 'up' : price.changePercent < 0 ? 'down' : 'flat';
  return {
    dailyChangePercent: price.changePercent,
    hasPrice: true,
    note: `Price is ${direction} ${Math.abs(price.changePercent).toFixed(2)}% against the previous close.`,
  };
}

/**
 * Points of scale per percent move.
 *
 * Two things have to be true at once. A normal move has to be able to reach
 * the ends of the scale, or the composite can never use them; and a single good
 * day must not be able to outvote where the price actually sits, or a stock
 * resting on its 52-week low reads as healthy on the strength of one session.
 * These gains give a 3% week and a 2% session the reach they need without
 * letting either saturate on a routine move.
 */
const WEEKLY_SCALE = 6;
const DAILY_SCALE = 8;

function rawRangePosition(price: StockPrice | null): number | null {
  if (!price) return null;
  const { fiftyTwoWeekHigh, fiftyTwoWeekLow, price: current } = price;
  if (fiftyTwoWeekHigh === null || fiftyTwoWeekLow === null) return null;
  if (fiftyTwoWeekHigh <= fiftyTwoWeekLow) return null;

  return ((current - fiftyTwoWeekLow) / (fiftyTwoWeekHigh - fiftyTwoWeekLow)) * 100;
}

/**
 * A move mapped onto the same 0-100 scale, around a flat period.
 *
 * The scales are set so a normal move can actually reach the ends of the scale.
 * At the original gains, a whole week of 3% moved the term by 12 points and a
 * single 2.5% session by 25, so both terms sat in a narrow band around neutral
 * and could never outvote the much wider range term. Averaging a wide input
 * with two narrow ones cannot produce the composite's own extremes, which left
 * the scale occupying 28 to 76 of its available 0 to 100.
 */
const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
/** NSE's normal session opens at 09:15 IST. */
const SESSION_OPEN_MS = (9 * 60 + 15) * 60_000;

/**
 * True when an NSE session opened after `sinceMs` and no later than `nowMs`.
 *
 * Sessions are weekdays from 09:15 IST. Exchange holidays are not known here,
 * so a holiday counts as a session. That errs the cautious way: a fallback
 * price's move is left out on a holiday rather than passed off as today's.
 */
export function sessionOpenedBetween(sinceMs: number, nowMs: number): boolean {
  if (!Number.isFinite(sinceMs) || !Number.isFinite(nowMs) || nowMs <= sinceMs) return false;
  // Any span longer than a weekend plus a day contains a weekday open.
  if (nowMs - sinceMs > 4 * DAY_MS) return true;

  const firstDay = Math.floor((sinceMs + IST_OFFSET_MS) / DAY_MS);
  const lastDay = Math.floor((nowMs + IST_OFFSET_MS) / DAY_MS);
  for (let day = firstDay; day <= lastDay; day += 1) {
    // Day 0 (1 Jan 1970) was a Thursday; 0 = Sunday, 6 = Saturday.
    const weekday = (day + 4) % 7;
    if (weekday === 0 || weekday === 6) continue;
    const open = day * DAY_MS - IST_OFFSET_MS + SESSION_OPEN_MS;
    if (open > sinceMs && open <= nowMs) return true;
  }
  return false;
}

/**
 * Whether a price's session move and recent move describe the latest session.
 *
 * A live quote is the provider's answer now, so its moves are current, even on
 * a holiday when that answer is the last close. Every other price (a cached
 * quote, the stale cache, the end-of-day snapshot) was obtained earlier. If a
 * session has opened since we last asked the provider, the moves it carries
 * belong to an earlier session and must not be read as today's (#22).
 */
export function movesAreCurrent(price: StockPrice | null, now: number = Date.now()): boolean {
  if (!price || price.freshness.kind === 'live') return true;
  const asked = Date.parse(price.fetchedAt);
  const since = Number.isNaN(asked) ? Date.parse(price.quotedAt ?? '') : asked;
  if (Number.isNaN(since)) return false;
  return !sessionOpenedBetween(since, now);
}

function movePosition(changePercent: number | null, scale: number): number | null {
  if (changePercent === null || !Number.isFinite(changePercent)) return null;
  return Math.max(0, Math.min(100, 50 + changePercent * scale));
}

/**
 * The three label states describe how price and coverage have been behaving.
 *
 * They deliberately do not say "falling" or "near its low". These inputs
 * measure a blend: a stock resting on its 52-week low while flat and one in
 * freefall carry the same label, so any location or movement claim is
 * unsupported. Measured behaviour is what the label can state; the popover
 * carries where the price actually sits and how fast it is moving.
 */
export type SignalsState = 'buoyant' | 'steady' | 'soft';

function describeRange(raw: number): string {
  if (raw <= 10) return 'The price sits in the bottom tenth of its 52-week range.';
  if (raw >= 90) return 'The price sits in the top tenth of its 52-week range.';
  return `The price sits ${raw.toFixed(0)}% of the way between its 52-week low and its 52-week high.`;
}

/**
 * A headline tone only counts toward the signals score when it is a real
 * reading: the news request succeeded, a tone was determined, and the tone
 * is not the thin-coverage neutral `summariseTone` returns when too few
 * headlines carried a direction. That neutral means "too little to call a
 * tone", not a balanced picture, so counting it as 50 pulls every thin
 * reading toward the middle and reports 4 of 4 inputs.
 */
export function isToneReported(news: {
  state: string;
  tone: 'positive' | 'negative' | 'neutral' | 'unknown';
  toneThin?: boolean;
} | null): boolean {
  return (
    news !== null && news.state === 'ok' && news.tone !== 'unknown' && !news.toneThin
  );
}

/**
 * A market-position reading for the third card.
 *
 * This is deliberately not a quality score, and it is labelled with its own
 * vocabulary rather than the above, around or below the middle of the other two cards.
 * A company near its 52-week low is low here and may be an excellent business,
 * and a reader who assumed the three cards were comparable judgements would
 * misread it.
 */
export function calculateSignalsScore(
  price: StockPrice | null,
  tone: 'positive' | 'negative' | 'neutral' | 'unknown' | null,
  toneReported: boolean,
  now: number = Date.now()
): {
  score: number | null;
  state: SignalsState | null;
  coverage: number;
  available: number;
  notes: string[];
} {
  // Where the price sits in its range, as it is. This was once centred on 30,
  // from two samples taken during a fall, which read an ordinary share as
  // Buoyant once the market had recovered. Over the 245 sessions to 23 Dec 2026
  // the average Nifty 50 share sat at 50% of its range, between 24% and 71%.
  const rawRange = rawRangePosition(price);
  const rangeScore = rawRange === null ? null : Math.max(0, Math.min(100, rawRange));
  const rangeNote = rawRange === null ? '' : describeRange(rawRange);
  // A fallback price from before the latest session still says where the price
  // sits in its range, but its moves are an earlier session's, so both move
  // inputs are left out rather than scored as today's.
  const current = movesAreCurrent(price, now);
  // One line for both inputs: the card states the reason once, with the date,
  // under its rows, so the popover only points to it.
  const earlierSession = "Today's move and recent movement are not used; the note in this card says why.";
  const inputs: {
    label: string;
    value: number | null;
    weight: number;
    note: (value: number) => string;
    /** Said instead of "not available" when the input was dropped on purpose. */
    missing?: string;
  }[] = [
    {
      label: '12-month range position',
      value: rangeScore,
      // Double weight. The range term is the slowest and most informative input:
      // a stock resting on its 52-week low should not be rescued by one good
      // session.
      weight: 2,
      note: () => rangeNote,
    },
    {
      label: 'Recent movement',
      value: current ? movePosition(price?.recentChangePercent ?? null, WEEKLY_SCALE) : null,
      weight: 1,
      missing: current ? undefined : earlierSession,
      note: (value) =>
        value >= 50
          ? `Up over the few sessions before the latest one, at ${value.toFixed(0)} on the movement scale.`
          : `Down over the few sessions before the latest one, at ${value.toFixed(0)} on the movement scale.`,
    },
    {
      label: "Today's move",
      value: current ? movePosition(price?.changePercent ?? null, DAILY_SCALE) : null,
      weight: 1,
      missing: current ? undefined : earlierSession,
      note: (value) =>
        value >= 50
          ? `The session is up, at ${value.toFixed(0)} on the day's scale.`
          : `The session is down, at ${value.toFixed(0)} on the day's scale.`,
    },
  ];

  // The range term keeps double weight, deliberately. Location is the input a
  // reader most needs respected: a stock sitting on its 52-week low should not
  // be rescued by one good session, and equal weighting let that happen in
  // testing. The cost is that location carries most of the variance, so when
  // the whole market is near its highs most companies read Buoyant.
  //
  // Headline tone only counts once enough articles were retrieved for it to
  // mean anything.
  if (toneReported && tone !== 'unknown' && tone !== null) {
    const toneValue = tone === 'positive' ? 70 : tone === 'negative' ? 30 : 50;
    inputs.push({
      label: 'Headline tone',
      value: toneValue,
      weight: 1,
      note: (value) =>
        value > 50
          ? 'Retrieved headlines read positive.'
          : value < 50
            ? 'Retrieved headlines read negative.'
            : 'Retrieved headlines read neutral.',
    });
  }

  const notes: string[] = [];
  let total = 0;
  let weight = 0;
  let available = 0;

  for (const input of inputs) {
    if (input.value === null) {
      const missing = input.missing ?? `${input.label} was not available, so it contributed nothing.`;
      if (!notes.includes(missing)) notes.push(missing);
      continue;
    }
    available += 1;
    weight += input.weight;
    total += input.value * input.weight;
    notes.push(input.note(input.value));
  }

  if (available === 0) {
    return { score: null, state: null, coverage: 0, available: 0, notes };
  }

  // Coverage is against every input the reading could have used, not just the
  // ones present in this call, so a page with no headlines cannot report full
  // coverage by quietly narrowing the denominator.
  const POSSIBLE_INPUTS = 4;

  const score = Math.round(total / weight);
  return {
    score,
    state: score >= 58 ? 'buoyant' : score >= 44 ? 'steady' : 'soft',
    coverage: available / POSSIBLE_INPUTS,
    available,
    notes,
  };
}

export type VerdictLabel = ScoreVerdict | 'insufficient-data';

export interface ScreeningVerdict {
  label: VerdictLabel;
  headline: string;
  summary: string;
  coverage: number;
  basis: string;
}

export interface StockMetrics {
  symbol: string;
  sectorProfile: SectorProfile;
  valuation: MetricScore;
  businessQuality: MetricScore;
  /** Mean of the sub-scores that exist, or null when none do. */
  overallScore: number | null;
  overallCoverage: number;
}

/**
 * Combine the two screening scores that actually exist.
 *
 * A missing sub-score is left out of the average and lowers the stated coverage
 * rather than pulling the result towards neutral.
 */
function combineOverall(valuation: MetricScore, quality: MetricScore): {
  score: number | null;
  coverage: number;
} {
  const present = [valuation, quality].filter((metric) => metric.score !== null);
  if (present.length === 0) return { score: null, coverage: 0 };

  const average = present.reduce((sum, metric) => sum + metric.score!, 0) / present.length;

  const considered = valuation.considered + quality.considered;
  const available = valuation.available + quality.available;

  return {
    score: clamp(Math.round(average)),
    coverage: considered === 0 ? 0 : available / considered,
  };
}

export function calculateMetrics(fundamentals: StockFundamentals): StockMetrics {
  const { profile } = inferSectorProfile(fundamentals.sector, fundamentals.industry);

  const valuation = calculateValuationScore(fundamentals, profile);
  const businessQuality = calculateBusinessQualityScore(fundamentals, profile);
  const overall = combineOverall(valuation, businessQuality);

  return {
    symbol: fundamentals.symbol,
    sectorProfile: profile,
    valuation,
    businessQuality,
    overallScore: overall.score,
    overallCoverage: overall.coverage,
  };
}

const inWords = (labels: string[]): string =>
  labels.length < 2 ? (labels[0] ?? '') : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;

/** Which figures moved the scores from 50, and which way. */
function describeMoves({ valuation, businessQuality }: StockMetrics): string {
  const moved = [...businessQuality.contributions, ...valuation.contributions];
  const name = (label: string) => (label === 'Dividend yield' ? 'dividend yield' : label);
  const added = moved.filter((entry) => entry.delta > 0).map((entry) => name(entry.label));
  const taken = moved.filter((entry) => entry.delta < 0).map((entry) => name(entry.label));

  if (added.length > 0 && taken.length > 0) {
    return `Against its sector's bands, ${inWords(added)} added points and ${inWords(taken)} took points away.`;
  }
  if (added.length > 0) return `Against its sector's bands, ${inWords(added)} added points and nothing took any away.`;
  if (taken.length > 0) return `Against its sector's bands, ${inWords(taken)} took points away and nothing added any.`;
  return "Every available figure is in the middle of its sector's bands.";
}

/**
 * Turn the screening scores into a plain-language reading.
 *
 * The wording says where the score landed and which figures moved it, and
 * leaves what to think of the company to the reader. An opinion on a security
 * is for a registered analyst, and a band comparison cannot support one: it
 * knows nothing of a fair price or of what comes next.
 */
export function describeVerdict(metrics: StockMetrics): ScreeningVerdict {
  const { overallScore, overallCoverage, valuation, businessQuality } = metrics;

  if (overallScore === null) {
    return {
      label: 'insufficient-data',
      headline: 'Not enough data to screen',
      summary:
        'The provider did not publish the metrics this screen needs, so Fin-alysis has nothing to compare against sector bands. It is not a judgement about the company.',
      coverage: 0,
      basis: 'No screening inputs were available.',
    };
  }

  const parts: string[] = [];
  if (valuation.score !== null) parts.push(`valuation ${valuation.score}/100`);
  if (businessQuality.score !== null) parts.push(`business quality ${businessQuality.score}/100`);

  const basis = `Based on ${parts.join(' and ')}, using ${metrics.sectorProfile.label} bands.`;

  const thin = overallCoverage < 0.5;
  const coverageNote = thin
    ? ` Only ${Math.round(overallCoverage * 100)}% of the metrics this screen uses were available, so treat the reading as provisional.`
    : '';

  if (overallScore >= ABOVE_FROM) {
    return {
      label: 'above',
      headline: 'Scores above the middle',
      summary: `${describeMoves(metrics)}${coverageNote}`,
      coverage: overallCoverage,
      basis,
    };
  }

  if (overallScore >= MIDDLE_FROM) {
    return {
      label: 'middle',
      headline: 'Scores around the middle',
      summary: `${describeMoves(metrics)}${coverageNote}`,
      coverage: overallCoverage,
      basis,
    };
  }

  return {
    label: 'below',
    headline: 'Scores below the middle',
    summary: `${describeMoves(metrics)}${coverageNote}`,
    coverage: overallCoverage,
    basis,
  };
}
