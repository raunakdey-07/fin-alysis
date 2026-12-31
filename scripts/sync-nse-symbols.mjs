/**
 * Refresh data/stocks.json, the list of NSE companies search and the app
 * know about, from NSE's own equity list.
 *
 *   pnpm run stocks:sync                    # update data/stocks.json
 *   pnpm run stocks:sync --dry-run          # print what would change, write nothing
 *   pnpm run stocks:sync --summary FILE     # also write a Markdown summary (used by CI)
 *   pnpm run stocks:sync --no-lookup        # skip the Screener.in industry lookups
 *
 * NSE's list (EQUITY_L.csv) has symbols and names but no industry, so a company
 * listed since the last run is looked up on its Screener.in page, which shows
 * the same NSE industry names the existing entries carry, and is given the
 * sector the list already uses for that industry. That page can lack an industry
 * in a company's first days, so one without is looked up again on every run.
 * Entries that have an industry keep it, and their sector. Runs weekly in
 * .github/workflows/stocks-sync.yml, which opens a PR for review.
 *
 * It also refreshes data/nifty50.json, the companies the market page counts,
 * and data/nifty500.json, from which a company's page names others like it.
 * NSE changes both indices in March and September.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const NSE_EQUITY_LIST_URL = 'https://archives.nseindia.com/content/equities/EQUITY_L.csv';
export const NIFTY_50_LIST_URL = 'https://archives.nseindia.com/content/indices/ind_nifty50list.csv';
export const NIFTY_NEXT_50_LIST_URL = 'https://archives.nseindia.com/content/indices/ind_niftynext50list.csv';
export const NIFTY_500_LIST_URL = 'https://archives.nseindia.com/content/indices/ind_nifty500list.csv';
const SCREENER_BASE_URL = 'https://www.screener.in';
// Overridable only so tests can run the whole script against a local server.
const equityListUrl = process.env.STOCKS_SYNC_EQUITY_LIST_URL || NSE_EQUITY_LIST_URL;
const screenerBaseUrl = process.env.STOCKS_SYNC_SCREENER_URL || SCREENER_BASE_URL;
const lookupGapMs = Number(process.env.STOCKS_SYNC_LOOKUP_GAP_MS ?? 1500);
const nifty50Url = process.env.STOCKS_SYNC_NIFTY_50_URL || NIFTY_50_LIST_URL;
const niftyNext50Url = process.env.STOCKS_SYNC_NIFTY_NEXT_50_URL || NIFTY_NEXT_50_LIST_URL;
const nifty500Url = process.env.STOCKS_SYNC_NIFTY_500_URL || NIFTY_500_LIST_URL;
const targetPath = path.resolve(process.cwd(), 'data/stocks.json');
const nifty50Path = path.resolve(process.cwd(), 'data/nifty50.json');
const nifty500Path = path.resolve(process.cwd(), 'data/nifty500.json');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36';

/**
 * Refuse to write when NSE's list is much shorter than ours. A truncated
 * download or a changed file format would otherwise delete most companies.
 */
export const MIN_KEPT_SHARE = 0.9;
/** The most Screener.in lookups made in one run, one every 1.5 s by default. */
const LOOKUP_LIMIT = 400;

export function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];

    if (char === '"') {
      const next = line[i + 1];
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
      continue;
    }

    current += char;
  }

  result.push(current.trim());
  return result;
}

function normalizeHeader(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeAlias(value) {
  return value
    .toLowerCase()
    .replace(/\b(limited|ltd|company|co|corporation|corp|inc|plc)\b/g, ' ')
    .replace(/[^a-z0-9&\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildDefaultAliases(symbol, name) {
  const aliases = new Set();
  const baseSymbol = symbol.replace(/\.NS$/i, '').toLowerCase();
  aliases.add(baseSymbol);

  const cleanName = name.replace(/\s+/g, ' ').trim();
  if (cleanName) aliases.add(cleanName.toLowerCase());

  const compactName = normalizeAlias(cleanName);
  if (compactName) aliases.add(compactName);

  if (compactName.includes(' and ')) {
    aliases.add(compactName.replace(/\band\b/g, '&').replace(/\s+/g, ' ').trim());
  }

  return Array.from(aliases).filter(Boolean);
}

function normalizeIndustryKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s&/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const SECTORS = {
  IT: 'Information Technology',
  BANKING: 'Banking & Financial Services',
  FMCG: 'FMCG & Consumer',
  PHARMA: 'Pharma & Healthcare',
  AUTO: 'Auto & Mobility',
  ENERGY: 'Energy & Utilities',
  METALS: 'Metals & Mining',
  INFRA: 'Infrastructure & Industrials',
  CHEMICALS: 'Chemicals',
  REALTY: 'Real Estate',
  TELECOM: 'Telecom & Media',
  TEXTILES: 'Textiles & Apparel',
  AGRI: 'Agriculture',
  OTHER: 'Other',
};

const INFER_RULES = [
  { sector: SECTORS.BANKING, patterns: [/\bbanks?\b/i, /\bfinances?\b/i, /\binsurances?\b/i, /\bbrokings?\b/i, /\basset managements?\b/i, /\bpayments?\b/i] },
  { sector: SECTORS.IT, patterns: [/\bsoftwares?\b/i, /\btechnolog/i, /\bit enabled services\b/i, /\bbpos?\b/i, /\bkpos?\b/i, /\bcomput/i, /\bdigitals?\b/i] },
  { sector: SECTORS.PHARMA, patterns: [/\bpharmas?\b/i, /\bpharmaceutical/i, /\bhealthcares?\b/i, /\bhospitals?\b/i, /\bbiotechs?\b/i, /\blabs\b/i] },
  { sector: SECTORS.AUTO, patterns: [/\bautos?\b/i, /\bvehicles?\b/i, /\bmotors?\b/i, /\btyres?\b/i, /\btractors?\b/i, /\bbatter(?:y|ies)\b/i] },
  { sector: SECTORS.ENERGY, patterns: [/\benergys?\b/i, /\boils?\b/i, /\bgass?\b/i, /\bpetros?\b/i, /\bpowers?\b/i, /\butilities\b/i, /\bsolars?\b/i] },
  { sector: SECTORS.METALS, patterns: [/\bmetals?\b/i, /\bminings?\b/i, /\bsteels?\b/i, /\baluminiums?\b/i, /\bcoppers?\b/i, /\bzincs?\b/i, /\birons?\b/i] },
  { sector: SECTORS.INFRA, patterns: [/\binfrastructures?\b/i, /\bconstructions?\b/i, /\bengineerings?\b/i, /\bindustrials?\b/i, /\bports\b/i, /\blogistics\b/i, /\bshippings?\b/i, /\bcements?\b/i, /\baerospaces?\b/i, /\bdefences?\b/i, /\bpackagings?\b/i, /\bpapers?\b/i] },
  { sector: SECTORS.CHEMICALS, patterns: [/\bchemicals?\b/i, /\bfertilizers?\b/i, /\bfertilis/i, /\bagrochem/i, /\bpigments?\b/i, /\bdyes?\b/i, /\bpolymers?\b/i, /\bplastics?\b/i, /\brubbers?\b/i] },
  { sector: SECTORS.REALTY, patterns: [/\brealtys?\b/i, /\breal estates?\b/i, /\bpropert(?:y|ies)\b/i, /\bdevelopers?\b/i, /\bhousings?\b/i] },
  { sector: SECTORS.TELECOM, patterns: [/\btelecoms?\b/i, /\bmedias?\b/i, /\bbroadcasts?\b/i, /\bcables?\b/i, /\bcommunications?\b/i, /\bdigital medias?\b/i] },
  { sector: SECTORS.TEXTILES, patterns: [/\btextiles?\b/i, /\bgarments?\b/i, /\bapparels?\b/i, /\byarns?\b/i, /\bspinnings?\b/i, /\bweavings?\b/i, /\bcottons?\b/i, /\bleathers?\b/i] },
  { sector: SECTORS.AGRI, patterns: [/\bagri\b/i, /\bagricultures?\b/i, /\bseeds?\b/i, /\bplantations?\b/i, /\bsugars?\b/i, /\bteas?\b/i, /\bcoffees?\b/i, /\bedible oils?\b/i, /\bdairys?\b/i] },
  { sector: SECTORS.FMCG, patterns: [/\bfmcg\b/i, /\bconsumers?\b/i, /\bretails?\b/i, /\bbeverages?\b/i, /\bfoods?\b/i, /\bpersonal cares?\b/i, /\bhouseholds?\b/i, /\bpaints?\b/i, /\bhotels?\b/i, /\brestaurants?\b/i, /\bfashions?\b/i, /\bfurnitures?\b/i, /\bfootwears?\b/i] },
];

function countMatches(patterns, text) {
  if (!text) return 0;
  return patterns.reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
}

/** Sectors set by hand, for companies the rules or the industry would misfile. */
export const SECTOR_OVERRIDES = {
  HDFCBANK: SECTORS.BANKING,
  ICICIBANK: SECTORS.BANKING,
  SBIN: SECTORS.BANKING,
  AXISBANK: SECTORS.BANKING,
  KOTAKBANK: SECTORS.BANKING,
  INDUSINDBK: SECTORS.BANKING,
  BAJFINANCE: SECTORS.BANKING,
  BAJAJFINSV: SECTORS.BANKING,
  TCS: SECTORS.IT,
  INFY: SECTORS.IT,
  HCLTECH: SECTORS.IT,
  WIPRO: SECTORS.IT,
  TECHM: SECTORS.IT,
  HINDUNILVR: SECTORS.FMCG,
  ITC: SECTORS.FMCG,
  NESTLEIND: SECTORS.FMCG,
  BRITANNIA: SECTORS.FMCG,
  SUNPHARMA: SECTORS.PHARMA,
  DRREDDY: SECTORS.PHARMA,
  CIPLA: SECTORS.PHARMA,
  DIVISLAB: SECTORS.PHARMA,
  TATAMOTORS: SECTORS.AUTO,
  MARUTI: SECTORS.AUTO,
  HEROMOTOCO: SECTORS.AUTO,
  EICHERMOT: SECTORS.AUTO,
  RELIANCE: SECTORS.ENERGY,
  ONGC: SECTORS.ENERGY,
  NTPC: SECTORS.ENERGY,
  POWERGRID: SECTORS.ENERGY,
  BPCL: SECTORS.ENERGY,
  IOC: SECTORS.ENERGY,
  GAIL: SECTORS.ENERGY,
  TATASTEEL: SECTORS.METALS,
  JSWSTEEL: SECTORS.METALS,
  HINDALCO: SECTORS.METALS,
  LT: SECTORS.INFRA,
  SIEMENS: SECTORS.INFRA,
  BHEL: SECTORS.INFRA,
  ABB: SECTORS.INFRA,
  ADANIPORTS: SECTORS.INFRA,
  ULTRACEMCO: SECTORS.INFRA,
  BHARTIARTL: SECTORS.TELECOM,
  TATACOMM: SECTORS.TELECOM,
  JPL: SECTORS.TELECOM,
};

export function inferSector(symbol, name, industry = '') {
  const bareSymbol = symbol.replace(/\.NS$/i, '').toUpperCase();
  const normalizedName = normalizeIndustryKey(name);
  const normalizedIndustry = normalizeIndustryKey(industry);

  const overrides = SECTOR_OVERRIDES;

  if (overrides[bareSymbol]) {
    return overrides[bareSymbol];
  }

  let bestSector = SECTORS.OTHER;
  let bestScore = 0;

  for (const rule of INFER_RULES) {
    const score = countMatches(rule.patterns, normalizedIndustry) * 4 + countMatches(rule.patterns, normalizedName) * 2;
    if (score > bestScore) {
      bestScore = score;
      bestSector = rule.sector;
    }
  }

  return bestScore >= 2 ? bestSector : SECTORS.OTHER;
}

function mergeAliases(...aliasGroups) {
  return Array.from(
    new Set(
      aliasGroups
        .flat()
        .map((alias) => String(alias).trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

/**
 * A rights entitlement, such as CAMLIN-RE1: a short-lived right to buy new
 * shares of a company that has its own row. It has no accounts to show.
 */
const RIGHTS_ENTITLEMENT = /-RE\d*$/;

/** Companies in NSE's EQUITY_L.csv as { symbol, name, industry }. */
export function parseEquityList(csv) {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error('NSE CSV appears empty');
  }

  const headers = parseCsvLine(lines[0]);
  const normalizedHeaders = headers.map(normalizeHeader);

  const symbolIndex = normalizedHeaders.findIndex((h) => h === 'symbol');
  const nameIndex = normalizedHeaders.findIndex((h) => h === 'name of company');
  const industryIndex = normalizedHeaders.findIndex((h) => h === 'industry');

  if (symbolIndex < 0 || nameIndex < 0) {
    throw new Error('Could not locate required columns in NSE CSV');
  }

  const rows = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const symbol = (cols[symbolIndex] || '').trim().toUpperCase();
    const name = (cols[nameIndex] || '').trim();

    if (!symbol || !name) continue;
    if (!/^[A-Z0-9&\-.]+$/.test(symbol)) continue;
    if (RIGHTS_ENTITLEMENT.test(symbol)) continue;

    rows.push({
      symbol: `${symbol}.NS`,
      name,
      industry: industryIndex >= 0 ? String(cols[industryIndex] || '').trim() : '',
    });
  }

  return rows;
}

function decodeEntities(text) {
  return text
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    // Last, so that "&amp;lt;" gives "&lt;" as written, and is not decoded twice.
    .replace(/&amp;/g, '&');
}

function linkText(html, title) {
  const anchor = html.match(new RegExp(`<a\\b[^>]*\\btitle\\s*=\\s*["']${title}["'][^>]*>([\\s\\S]*?)<\\/a>`, 'i'));
  if (!anchor) return '';
  return decodeEntities(anchor[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * The sector and industry a Screener.in company page links to. These use
 * NSE's classification names, e.g. "Telecommunication" and "Telecom -
 * Cellular & Fixed line services", the same names the existing entries carry.
 */
export function readScreenerClassification(html) {
  return { sector: linkText(html, 'Sector'), industry: linkText(html, 'Industry') };
}

/**
 * The sector most existing entries of each industry are filed under.
 *
 * New listings come with an NSE industry name (from Screener.in) and no
 * sector. Filing them the way the existing list files that industry keeps the
 * list consistent: on the current list this agrees with the stored sector for
 * 99% of entries, against 60% for the keyword rules.
 */
export function industrySectorTable(existing) {
  const counts = new Map();
  for (const entry of existing) {
    if (!entry.industry || !entry.sector || entry.sector === SECTORS.OTHER) continue;
    const bySector = counts.get(entry.industry) ?? new Map();
    bySector.set(entry.sector, (bySector.get(entry.sector) ?? 0) + 1);
    counts.set(entry.industry, bySector);
  }
  const table = new Map();
  for (const [industry, bySector] of counts) {
    const [sector] = [...bySector.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    table.set(industry, sector);
  }
  return table;
}

/**
 * Merge NSE's rows into the existing entries.
 *
 * `lookups` maps a symbol to its Screener.in classification, if found.
 * Returns the merged list, sorted by symbol, plus what was added, what was
 * removed, what got its industry only now, and what still has no sector.
 */
export function mergeStocks(existing, rows, lookups = new Map()) {
  const existingMap = new Map(existing.map((entry) => [entry.symbol, entry]));
  const byIndustry = industrySectorTable(existing);
  const mergedMap = new Map();
  const added = [];
  const classified = [];

  for (const row of rows) {
    const previous = existingMap.get(row.symbol);
    const lookup = lookups.get(row.symbol);
    const industry = row.industry || previous?.industry || lookup?.industry || '';
    const aliases = mergeAliases(
      Array.isArray(previous?.aliases) ? previous.aliases : [],
      buildDefaultAliases(row.symbol, row.name)
    );
    const bareSymbol = row.symbol.replace(/\.NS$/i, '').toUpperCase();
    // An entry with an industry keeps its sector. For any other, the sector is
    // still open: an override decides, then where the list files its industry,
    // then the keyword rules. With no industry yet, an old entry stays put.
    const settled = previous?.industry || !industry ? previous?.sector : undefined;
    const sector =
      (previous?.industry ? undefined : SECTOR_OVERRIDES[bareSymbol]) ??
      (settled ||
        byIndustry.get(industry) ||
        inferSector(row.symbol, row.name, `${industry} ${lookup?.sector ?? ''}`.trim()));

    const entry = {
      symbol: row.symbol,
      name: row.name || previous?.name?.trim() || '',
      industry,
      aliases,
      sector,
    };
    mergedMap.set(row.symbol, entry);
    if (!previous) added.push(entry);
    else if (entry.industry !== previous.industry || entry.sector !== previous.sector) classified.push(entry);
  }

  const removed = existing.filter((entry) => !mergedMap.has(entry.symbol));
  const merged = Array.from(mergedMap.values()).sort((a, b) => a.symbol.localeCompare(b.symbol));
  const unclassified = merged.filter(
    (entry) => entry.sector === SECTORS.OTHER && (!entry.industry || added.includes(entry))
  );

  return { merged, added, removed, classified, unclassified };
}

/** Throws when NSE's list looks truncated against the current file. */
export function checkListSize(existingCount, fetchedCount) {
  if (fetchedCount < existingCount * MIN_KEPT_SHARE) {
    throw new Error(
      `NSE's list has ${fetchedCount} companies against ${existingCount} in data/stocks.json. ` +
        `That looks like a truncated download or a format change, so nothing was written.`
    );
  }
}

const bare = (symbol) => symbol.replace(/\.NS$/i, '');

/** A Markdown summary of a sync, for the PR body and the console. */
export function renderSummary({ merged, added, removed, classified, unclassified, lookupNote }) {
  const lines = [
    `**${merged.length}** companies after this sync: **${added.length}** added, **${removed.length}** removed.`,
    '',
  ];
  const table = (title, entries) => {
    if (entries.length === 0) return;
    lines.push(title, '', '| Symbol | Name | Sector | Industry |', '|---|---|---|---|');
    for (const entry of entries) {
      lines.push(`| ${bare(entry.symbol)} | ${entry.name} | ${entry.sector} | ${entry.industry || '—'} |`);
    }
    lines.push('');
  };
  table('### Added', added);
  table('### Classified since the last sync', classified);
  if (removed.length > 0) {
    lines.push(
      '### Removed',
      '',
      'No longer in NSE\'s equity list (delisted, suspended or renamed). A renamed company appears under Added with its new symbol, without the old aliases.',
      '',
      removed.map((entry) => `${bare(entry.symbol)} (${entry.name})`).join(', '),
      ''
    );
  }
  if (unclassified.length > 0) {
    lines.push(
      '### Needs a sector',
      '',
      'No sector could be inferred, so these are filed under "Other" and scored against the general bands. ' +
        'Those without an industry are looked up again on every sync, so a new listing usually needs nothing. ' +
        'To set one by hand, add it to `SECTOR_OVERRIDES` in `scripts/sync-nse-symbols.mjs`.',
      '',
      unclassified.map((entry) => bare(entry.symbol)).join(', '),
      ''
    );
  }
  if (lookupNote) lines.push(lookupNote, '');
  return lines.join('\n');
}

/**
 * The symbols in NSE's Nifty 50 file, sorted. Throws unless there are exactly
 * 50 and the stock list knows them all, because a short or unknown list would
 * quietly change what "34 of the Nifty 50" counts.
 */
export function parseNifty50(csv, knownSymbols) {
  const [header, ...lines] = csv.split(/\r?\n/).filter((line) => line.trim());
  const column = parseCsvLine(header ?? '').map(normalizeHeader).indexOf('symbol');
  if (column < 0) throw new Error('no Symbol column');
  const symbols = [...new Set(lines.map((line) => (parseCsvLine(line)[column] ?? '').toUpperCase()).filter(Boolean))].sort();
  if (symbols.length !== 50) throw new Error(`${symbols.length} companies instead of 50`);
  const unknown = symbols.filter((symbol) => !knownSymbols.has(`${symbol}.NS`));
  if (unknown.length > 0) throw new Error(`not in the stock list: ${unknown.join(', ')}`);
  return symbols;
}

/**
 * What data/nifty500.json holds: the 50 companies after the Nifty 50, and NSE's
 * industry for every company of the Nifty 500, both sorted.
 *
 * NSE keeps an extra company in an index for a while after a demerger, so the
 * counts may be off by a few. More than that means a broken download. Companies
 * that the stock list does not hold, such as property trusts, are left out.
 */
export function parseNifty500(nifty500Csv, next50Csv, knownSymbols) {
  const read = (csv, about) => {
    const [header, ...lines] = csv.split(/\r?\n/).filter((line) => line.trim());
    const columns = parseCsvLine(header ?? '').map(normalizeHeader);
    const symbolColumn = columns.indexOf('symbol');
    const industryColumn = columns.indexOf('industry');
    if (symbolColumn < 0 || industryColumn < 0) throw new Error('no Symbol or Industry column');
    const rows = new Map();
    for (const line of lines) {
      const cells = parseCsvLine(line);
      const symbol = (cells[symbolColumn] ?? '').toUpperCase();
      const industry = cells[industryColumn] ?? '';
      if (symbol && industry) rows.set(symbol, industry);
    }
    if (Math.abs(rows.size - about) > 5) throw new Error(`${rows.size} companies instead of ${about}`);
    return rows;
  };

  const industries = {};
  const kept = [...read(nifty500Csv, 500)].filter(([symbol]) => knownSymbols.has(`${symbol}.NS`));
  if (kept.length < 480) throw new Error(`only ${kept.length} of them are in the stock list`);
  for (const [symbol, industry] of kept) (industries[industry] ??= []).push(symbol);
  return {
    next50: [...read(next50Csv, 50).keys()].filter((symbol) => knownSymbols.has(`${symbol}.NS`)).sort(),
    industries: Object.fromEntries(
      Object.keys(industries).sort().map((industry) => [industry, industries[industry].sort()])
    ),
  };
}

async function fetchIndexList(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/csv,*/*' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

/** Refresh the Nifty 500 list. As below, a failure only leaves the old list in place. */
async function syncNifty500(knownSymbols, dryRun) {
  const current = JSON.parse(fs.readFileSync(nifty500Path, 'utf8'));
  try {
    const next = parseNifty500(await fetchIndexList(nifty500Url), await fetchIndexList(niftyNext50Url), knownSymbols);
    const same = JSON.stringify([current.next50, current.industries]) === JSON.stringify([next.next50, next.industries]);
    if (same) return 'The Nifty 500 list is unchanged.';
    if (!dryRun) {
      const file = { index: 'Nifty 500', asOf: new Date().toISOString().slice(0, 10), ...next };
      fs.writeFileSync(nifty500Path, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
    }
    const members = (list) => new Set(Object.values(list.industries).flat());
    const [before, after] = [members(current), members(next)];
    const joined = [...after].filter((symbol) => !before.has(symbol));
    const left = [...before].filter((symbol) => !after.has(symbol));
    return `**Nifty 500:** ${joined.length} joined, ${left.length} left${
      joined.length + left.length === 0 ? '; an industry or the Next 50 changed' : ''
    }.`;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `**The Nifty 500 list was not refreshed** (${reason}). It is the list of ${current.asOf}.`;
  }
}

/** Refresh the Nifty 50 list. A failure is reported and never stops the stock list. */
async function syncNifty50(knownSymbols, dryRun) {
  const current = JSON.parse(fs.readFileSync(nifty50Path, 'utf8'));
  try {
    const symbols = parseNifty50(await fetchIndexList(nifty50Url), knownSymbols);
    const joined = symbols.filter((symbol) => !current.symbols.includes(symbol));
    const left = current.symbols.filter((symbol) => !symbols.includes(symbol));
    if (joined.length === 0 && left.length === 0) return 'The Nifty 50 list is unchanged.';
    if (!dryRun) {
      const next = { ...current, asOf: new Date().toISOString().slice(0, 10), symbols };
      fs.writeFileSync(nifty50Path, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    }
    return `**Nifty 50:** ${joined.join(', ')} joined, ${left.join(', ')} left.`;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `**The Nifty 50 list was not refreshed** (${reason}). It is the list of ${current.asOf}; NSE changes it in March and September.`;
  }
}

async function fetchNseRows() {
  const response = await fetch(equityListUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/csv,*/*' },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch NSE equity list (${response.status})`);
  }

  return parseEquityList(await response.text());
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Screener.in classification for each symbol, one request at a time. */
async function lookupClassifications(symbols) {
  const lookups = new Map();
  let note = '';
  const todo = symbols.slice(0, LOOKUP_LIMIT);
  if (symbols.length > todo.length) {
    note = `Looked up the first ${todo.length} of ${symbols.length} companies on Screener.in; the rest were classified by name.`;
  }

  for (const [index, symbol] of todo.entries()) {
    if (index > 0) await sleep(lookupGapMs);
    try {
      const response = await fetch(`${screenerBaseUrl}/company/${encodeURIComponent(bare(symbol))}/`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 429) {
        note = `Screener.in rate-limited the lookups after ${index} of ${todo.length}; the rest were classified by name.`;
        break;
      }
      if (!response.ok) continue;
      const classification = readScreenerClassification(await response.text());
      if (classification.industry || classification.sector) lookups.set(symbol, classification);
    } catch {
      // A failed lookup only means this company is classified by its name.
    }
  }

  return { lookups, note };
}

function readFlags(argv) {
  const flags = { dryRun: false, lookup: true, summary: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dry-run') flags.dryRun = true;
    else if (argv[i] === '--no-lookup') flags.lookup = false;
    else if (argv[i] === '--summary') flags.summary = argv[(i += 1)] ?? null;
  }
  return flags;
}

async function main() {
  const flags = readFlags(process.argv.slice(2));
  const existing = JSON.parse(fs.readFileSync(targetPath, 'utf8'));

  const nseRows = await fetchNseRows();
  checkListSize(existing.length, nseRows.length);

  // New companies first, then those that had no industry on an earlier run.
  const industries = new Map(existing.map((entry) => [entry.symbol, entry.industry]));
  const symbols = nseRows.map((row) => row.symbol);
  const newSymbols = symbols.filter((symbol) => !industries.has(symbol));
  const withoutIndustry = symbols.filter((symbol) => industries.get(symbol) === '');
  const { lookups, note } = flags.lookup
    ? await lookupClassifications([...newSymbols, ...withoutIndustry])
    : { lookups: new Map(), note: 'Screener.in lookups were skipped (--no-lookup); new companies were classified by name.' };

  const result = mergeStocks(existing, nseRows, lookups);
  const listed = new Set(result.merged.map((entry) => entry.symbol));
  const nifty50 = await syncNifty50(listed, flags.dryRun);
  const nifty500 = await syncNifty500(listed, flags.dryRun);
  const summary = `${renderSummary({ ...result, lookupNote: note })}\n${nifty50}\n\n${nifty500}`;

  if (!flags.dryRun) {
    fs.writeFileSync(targetPath, `${JSON.stringify(result.merged, null, 2)}\n`, 'utf8');
  }
  if (flags.summary) fs.writeFileSync(flags.summary, `${summary}\n`, 'utf8');

  console.log(summary);
  console.log(flags.dryRun ? 'Dry run: data/stocks.json was not changed.' : 'Wrote data/stocks.json.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
