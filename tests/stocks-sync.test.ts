/**
 * The stock list sync (scripts/sync-nse-symbols.mjs).
 *
 * It runs weekly in CI and opens a PR, so its behaviour on new listings,
 * delistings and a bad download is pinned here without touching the network.
 */
import { execFile, execFileSync } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MIN_KEPT_SHARE,
  SECTORS,
  checkListSize,
  industrySectorTable,
  mergeStocks,
  parseEquityList,
  parseNifty50,
  parseNifty500,
  readScreenerClassification,
  renderSummary,
} from '../scripts/sync-nse-symbols.mjs';

/** The header and a few rows in the shape of NSE's EQUITY_L.csv. */
const EQUITY_L = [
  'SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE',
  'ITC,ITC Limited,EQ,23-AUG-1995,10,1,INE154A01025,1',
  'JPL,Jio Platforms Limited,EQ,28-OCT-2026,10,1,INE0BJO01010,10',
  'NEWCHEM,"Acme Speciality Chemicals, Limited",EQ,02-NOV-2026,10,1,INE000X01011,10',
  'ZZQUIET,Zenith Quiet Holdings Limited,EQ,10-NOV-2026,10,1,INE000Y01012,10',
  'ORBIT,Orbit Brands Limited,EQ,12-NOV-2026,10,1,INE000W01014,10',
  'BAD SYMBOL,Not A Real Row,EQ,10-NOV-2026,10,1,INE000Z01013,10',
].join('\n');

const existing = [
  {
    symbol: 'ITC.NS',
    name: 'ITC Limited',
    industry: 'Diversified FMCG',
    aliases: ['itc', 'itc limited', 'wills'],
    sector: 'FMCG & Consumer',
  },
  {
    symbol: 'GONEAWAY.NS',
    name: 'Gone Away Limited',
    industry: 'Diversified',
    aliases: ['goneaway'],
    sector: 'Infrastructure & Industrials',
  },
];

describe('parseEquityList', () => {
  it('reads symbols and names, keeps quoted commas, and skips malformed symbols', () => {
    const rows = parseEquityList(EQUITY_L);
    expect(rows.map((row) => row.symbol)).toEqual(['ITC.NS', 'JPL.NS', 'NEWCHEM.NS', 'ZZQUIET.NS', 'ORBIT.NS']);
    expect(rows[2].name).toBe('Acme Speciality Chemicals, Limited');
    expect(rows.every((row) => row.industry === '')).toBe(true);
  });

  it('leaves out rights entitlements, and keeps companies with a hyphen', () => {
    const rows = parseEquityList(
      [
        'SYMBOL,NAME OF COMPANY',
        'CAMLINFINE,Camlin Fine Sciences Limited',
        'CAMLIN-RE1,Camlin Fine Sciences Limited-RE',
        'ACME-RE,Acme Limited-RE',
        'BAJAJ-AUTO,Bajaj Auto Limited',
        'ACME-REIT,Acme Reit Limited',
      ].join('\n')
    );
    expect(rows.map((row) => row.symbol)).toEqual(['CAMLINFINE.NS', 'BAJAJ-AUTO.NS', 'ACME-REIT.NS']);
  });

  it('refuses a file without the columns it needs', () => {
    expect(() => parseEquityList('TICKER,COMPANY\nITC,ITC Limited')).toThrow(/required columns/);
    expect(() => parseEquityList('')).toThrow(/empty/);
  });
});

describe('readScreenerClassification', () => {
  it("reads the sector and industry links from a company page", () => {
    const html =
      '<p class="sub"><a href="/market/IN06/" title="Sector">Telecommunication</a> ' +
      '<a href="/market/IN06/IN0601/IN060101/" title="Industry">Telecom - Cellular &amp; Fixed line services</a></p>';
    expect(readScreenerClassification(html)).toEqual({
      sector: 'Telecommunication',
      industry: 'Telecom - Cellular & Fixed line services',
    });
    expect(readScreenerClassification('<html></html>')).toEqual({ sector: '', industry: '' });
  });

  it('decodes a name once', () => {
    const html = '<a title="Sector">A &amp;amp; B</a> <a title="Industry">C &amp;lt; D</a>';
    expect(readScreenerClassification(html)).toEqual({ sector: 'A &amp; B', industry: 'C &lt; D' });
  });
});

describe('mergeStocks', () => {
  const rows = parseEquityList(EQUITY_L);
  const lookups = new Map([
    ['JPL.NS', { sector: 'Telecommunication', industry: 'Telecom - Cellular & Fixed line services' }],
    ['NEWCHEM.NS', { sector: 'Chemicals', industry: 'Specialty Chemicals' }],
    // Same NSE industry as ITC, and nothing in the name to go on.
    ['ORBIT.NS', { sector: 'Fast Moving Consumer Goods', industry: 'Diversified FMCG' }],
  ]);
  const result = mergeStocks(existing, rows, lookups);
  const bySymbol = new Map(result.merged.map((entry) => [entry.symbol, entry]));

  it('keeps what an existing entry already carries', () => {
    expect(bySymbol.get('ITC.NS')).toEqual({
      symbol: 'ITC.NS',
      name: 'ITC Limited',
      industry: 'Diversified FMCG',
      aliases: ['itc', 'itc limited', 'wills'],
      sector: 'FMCG & Consumer',
    });
  });

  it('adds a new listing with its industry and sector', () => {
    expect(bySymbol.get('JPL.NS')).toMatchObject({
      name: 'Jio Platforms Limited',
      industry: 'Telecom - Cellular & Fixed line services',
      sector: SECTORS.TELECOM,
    });
    expect(bySymbol.get('JPL.NS')!.aliases).toEqual(expect.arrayContaining(['jpl', 'jio platforms']));
    expect(bySymbol.get('NEWCHEM.NS')).toMatchObject({ industry: 'Specialty Chemicals', sector: SECTORS.CHEMICALS });
  });

  it('files a new listing the way the list already files its industry', () => {
    expect(industrySectorTable(existing).get('Diversified FMCG')).toBe('FMCG & Consumer');
    expect(bySymbol.get('ORBIT.NS')).toMatchObject({ industry: 'Diversified FMCG', sector: 'FMCG & Consumer' });
  });

  it('falls back to the keyword rules, plurals included, for an industry the list has not seen', () => {
    // "Specialty Chemicals": the old rule only matched the singular "chemical".
    expect(bySymbol.get('NEWCHEM.NS')!.sector).toBe(SECTORS.CHEMICALS);
  });

  it('files a company it cannot classify under Other, and says so', () => {
    expect(bySymbol.get('ZZQUIET.NS')!.sector).toBe(SECTORS.OTHER);
    expect(result.unclassified.map((entry) => entry.symbol)).toEqual(['ZZQUIET.NS']);
  });

  describe('a company that had no industry when it was added', () => {
    const waiting = [
      ...existing,
      { symbol: 'ORBIT.NS', name: 'Orbit Brands Limited', industry: '', aliases: ['orbit', 'orb'], sector: 'Other' },
      { symbol: 'ZZQUIET.NS', name: 'Zenith Quiet Holdings Limited', industry: '', aliases: ['zzquiet'], sector: 'Other' },
    ];
    const later = mergeStocks(waiting, rows, lookups);
    const orbit = later.merged.find((entry) => entry.symbol === 'ORBIT.NS');

    it('is filed properly once Screener.in names its industry', () => {
      expect(orbit).toMatchObject({ industry: 'Diversified FMCG', sector: 'FMCG & Consumer' });
      expect(orbit!.aliases).toContain('orb');
      expect(later.classified.map((entry) => entry.symbol)).toEqual(['ORBIT.NS']);
      expect(renderSummary({ ...later, lookupNote: '' })).toMatch(/### Classified since the last sync[\s\S]*\| ORBIT \|/);
    });

    it('is still named while it has none', () => {
      expect(later.unclassified.map((entry) => entry.symbol)).toEqual(['ZZQUIET.NS']);
    });
  });

  it('reports additions and removals, and sorts by symbol', () => {
    expect(result.added.map((entry) => entry.symbol)).toEqual(['JPL.NS', 'NEWCHEM.NS', 'ZZQUIET.NS', 'ORBIT.NS']);
    expect(result.removed.map((entry: { symbol: string }) => entry.symbol)).toEqual(['GONEAWAY.NS']);
    const symbols = result.merged.map((entry) => entry.symbol);
    expect(symbols).toEqual([...symbols].sort((a, b) => a.localeCompare(b)));
  });

  it('summarises the run for the PR', () => {
    const summary = renderSummary({ ...result, lookupNote: '' });
    expect(summary).toContain('**5** companies after this sync: **4** added, **1** removed.');
    expect(summary).toContain('| JPL | Jio Platforms Limited | Telecom & Media | Telecom - Cellular & Fixed line services |');
    expect(summary).toContain('GONEAWAY (Gone Away Limited)');
    expect(summary).toMatch(/### Needs a sector[\s\S]*ZZQUIET/);
  });
});

describe('on the real list', () => {
  const real = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/stocks.json'), 'utf8')) as {
    symbol: string;
    name: string;
    industry: string;
    sector: string;
  }[];

  it('changes nothing when NSE lists exactly the companies already there', () => {
    const rows = real.map((entry) => ({ symbol: entry.symbol, name: entry.name, industry: '' }));
    const { merged, added, removed } = mergeStocks(real, rows);
    expect(added).toHaveLength(0);
    expect(removed).toHaveLength(0);
    expect(merged).toEqual(real);
  });

  it('would file at least 98% of the list in its stored sector, if each company were new', () => {
    // Leave one out: build the table without the company, then classify it.
    let covered = 0;
    let correct = 0;
    for (const [index, entry] of real.entries()) {
      const sector = industrySectorTable(real.filter((_, other) => other !== index)).get(entry.industry);
      if (!sector) continue;
      covered += 1;
      if (sector === entry.sector) correct += 1;
    }
    expect(covered / real.length).toBeGreaterThan(0.98);
    expect(correct / covered).toBeGreaterThan(0.98);
  }, 60_000);
});

describe('checkListSize', () => {
  it(`refuses a list under ${MIN_KEPT_SHARE * 100}% of the current one`, () => {
    expect(() => checkListSize(2364, 2000)).toThrow(/truncated download/);
    expect(() => checkListSize(2364, 2128)).not.toThrow();
  });
});

describe('validate-stocks-dataset', () => {
  it('accepts a company filed under Other', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stocks-'));
    fs.mkdirSync(path.join(dir, 'data'));
    fs.writeFileSync(
      path.join(dir, 'data', 'stocks.json'),
      JSON.stringify([{ symbol: 'ZZQUIET.NS', name: 'Zenith Quiet Holdings Limited', industry: '', aliases: ['zzquiet'], sector: 'Other' }])
    );
    const script = path.resolve(__dirname, '../scripts/validate-stocks-dataset.mjs');
    expect(execFileSync('node', [script], { cwd: dir, encoding: 'utf8' })).toMatch(/Stocks dataset valid: 1 entries/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

const NIFTY_50_FILE = `${JSON.stringify({ index: 'Nifty 50', asOf: '2026-01-01', symbols: ['ITC'] }, null, 2)}\n`;

describe('parseNifty50', () => {
  const symbols = Array.from({ length: 50 }, (_, index) => `CO${String(index).padStart(2, '0')}`);
  const file = (list: string[]) =>
    ['Company Name,Industry,Symbol,Series,ISIN Code', ...list.map((symbol) => `"${symbol}, Inc",Any,${symbol},EQ,INE0`)].join('\r\n');
  const known = new Set(symbols.map((symbol) => `${symbol}.NS`));

  it('reads the symbol column, whatever commas the names hold', () => {
    expect(parseNifty50(file([...symbols].reverse()), known)).toEqual(symbols);
  });
  it('refuses a list that is short, unknown to the stock list, or not a list', () => {
    expect(() => parseNifty50(file(symbols.slice(1)), known)).toThrow('49 companies instead of 50');
    expect(() => parseNifty50(file(symbols), new Set(['CO00.NS']))).toThrow(/not in the stock list/);
    expect(() => parseNifty50('<html>Access denied</html>', known)).toThrow('no Symbol column');
  });
});

const NIFTY_500_FILE = `${JSON.stringify({ index: 'Nifty 500', asOf: '2026-01-01', next50: [], industries: { FMCG: ['ITC'] } }, null, 2)}\n`;

describe('parseNifty500', () => {
  const names = (count: number, prefix: string) => Array.from({ length: count }, (_, index) => `${prefix}${index}`);
  const file = (list: string[], industry = 'Power') =>
    ['Company Name,Industry,Symbol,Series,ISIN Code', ...list.map((symbol) => `"${symbol}, Inc",${industry},${symbol},EQ,INE0`)].join('\r\n');
  const all = names(499, 'CO');
  const known = new Set(all.map((symbol) => `${symbol}.NS`));
  const next = file(all.slice(0, 50));

  it('groups the companies by industry and leaves out those not in the stock list', () => {
    const list = parseNifty500(`${file([...all].reverse())}\r\nA Trust,Realty,TRUST,RR,INE0`, next, known);
    expect(Object.keys(list.industries)).toEqual(['Power']);
    expect(list.industries.Power).toEqual([...all].sort());
    expect(list.next50).toHaveLength(50);
  });
  it('refuses a short list, a strange one, or a page that is not a list', () => {
    expect(() => parseNifty500(file(all.slice(0, 200)), next, known)).toThrow('200 companies instead of 500');
    expect(() => parseNifty500(file(all), file(all.slice(0, 3)), known)).toThrow('3 companies instead of 50');
    expect(() => parseNifty500(file(names(500, 'XX')), next, known)).toThrow('only 0 of them');
    expect(() => parseNifty500('<html>Access denied</html>', next, known)).toThrow('no Symbol or Industry column');
  });
});

describe('the script end to end, against a local stand-in for NSE and Screener.in', () => {
  const script = path.resolve(__dirname, '../scripts/sync-nse-symbols.mjs');
  const run = promisify(execFile);
  let server: http.Server;
  let base = '';
  let csv = EQUITY_L;
  let nifty50Csv = '';

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      if (request.url === '/EQUITY_L.csv') {
        response.end(csv);
      } else if (request.url === '/nifty50.csv' && nifty50Csv) {
        response.end(nifty50Csv);
      } else if (request.url === '/company/JPL/') {
        response.end('<a href="/m/" title="Sector">Telecommunication</a><a href="/m/i/" title="Industry">Telecom - Cellular &amp; Fixed line services</a>');
      } else {
        response.statusCode = 404;
        response.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  function workdir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stocks-sync-'));
    fs.mkdirSync(path.join(dir, 'data'));
    fs.writeFileSync(path.join(dir, 'data', 'stocks.json'), `${JSON.stringify(existing, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'data', 'nifty50.json'), NIFTY_50_FILE);
    fs.writeFileSync(path.join(dir, 'data', 'nifty500.json'), NIFTY_500_FILE);
    return dir;
  }
  const env = () => ({
    ...process.env,
    STOCKS_SYNC_EQUITY_LIST_URL: `${base}/EQUITY_L.csv`,
    STOCKS_SYNC_SCREENER_URL: base,
    STOCKS_SYNC_NIFTY_50_URL: `${base}/nifty50.csv`,
    STOCKS_SYNC_NIFTY_NEXT_50_URL: `${base}/next50.csv`,
    STOCKS_SYNC_NIFTY_500_URL: `${base}/nifty500.csv`,
    STOCKS_SYNC_LOOKUP_GAP_MS: '0',
  });

  it('writes the merged list and a summary', async () => {
    csv = EQUITY_L;
    const dir = workdir();
    const summary = path.join(dir, 'summary.md');
    await run('node', [script, '--summary', summary], { cwd: dir, env: env() });

    const written = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'stocks.json'), 'utf8'));
    expect(written.map((entry: { symbol: string }) => entry.symbol)).toEqual([
      'ITC.NS', 'JPL.NS', 'NEWCHEM.NS', 'ORBIT.NS', 'ZZQUIET.NS',
    ]);
    expect(written.find((entry: { symbol: string }) => entry.symbol === 'JPL.NS').industry).toBe(
      'Telecom - Cellular & Fixed line services'
    );
    expect(fs.readFileSync(summary, 'utf8')).toContain('| JPL | Jio Platforms Limited | Telecom & Media |');
    // The index file did not answer: that is said, and the stock list still went through.
    expect(fs.readFileSync(summary, 'utf8')).toMatch(/Nifty 50 list was not refreshed.*HTTP 404.*list of 2026-01-01/);
    expect(fs.readFileSync(summary, 'utf8')).toMatch(/Nifty 500 list was not refreshed.*HTTP 404.*list of 2026-01-01/);
    expect(fs.readFileSync(path.join(dir, 'data', 'nifty500.json'), 'utf8')).toBe(NIFTY_500_FILE);
    expect(fs.readFileSync(path.join(dir, 'data', 'nifty50.json'), 'utf8')).toBe(NIFTY_50_FILE);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('asks again about a listed company that has no industry', async () => {
    csv = EQUITY_L;
    const dir = workdir();
    const file = path.join(dir, 'data', 'stocks.json');
    const jio = { symbol: 'JPL.NS', name: 'Jio Platforms Limited', industry: '', aliases: ['jpl'], sector: 'Other' };
    fs.writeFileSync(file, JSON.stringify([...existing, jio]));
    await run('node', [script], { cwd: dir, env: env() });
    const written = JSON.parse(fs.readFileSync(file, 'utf8')) as { symbol: string }[];
    expect(written.find((entry) => entry.symbol === 'JPL.NS')).toMatchObject({
      industry: 'Telecom - Cellular & Fixed line services',
      sector: SECTORS.TELECOM,
    });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('does not replace the Nifty 50 with a short list', async () => {
    csv = EQUITY_L;
    nifty50Csv = 'Company Name,Industry,Symbol,Series,ISIN Code\nITC Ltd.,FMCG,ITC,EQ,INE154A01025';
    const dir = workdir();
    const { stdout } = await run('node', [script, '--no-lookup'], { cwd: dir, env: env() });
    nifty50Csv = '';
    expect(stdout).toContain('1 companies instead of 50');
    expect(fs.readFileSync(path.join(dir, 'data', 'nifty50.json'), 'utf8')).toBe(NIFTY_50_FILE);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('changes nothing on a dry run', async () => {
    csv = EQUITY_L;
    const dir = workdir();
    const before = fs.readFileSync(path.join(dir, 'data', 'stocks.json'), 'utf8');
    const { stdout } = await run('node', [script, '--dry-run', '--no-lookup'], { cwd: dir, env: env() });
    expect(stdout).toContain('Dry run: data/stocks.json was not changed.');
    expect(fs.readFileSync(path.join(dir, 'data', 'stocks.json'), 'utf8')).toBe(before);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('fails without writing when NSE sends a truncated list', async () => {
    // One company against two in the file: under the 90% floor.
    csv = EQUITY_L.split('\n').slice(0, 2).join('\n');
    const dir = workdir();
    const before = fs.readFileSync(path.join(dir, 'data', 'stocks.json'), 'utf8');
    await expect(run('node', [script], { cwd: dir, env: env() })).rejects.toMatchObject({
      stderr: expect.stringMatching(/truncated download/),
    });
    expect(fs.readFileSync(path.join(dir, 'data', 'stocks.json'), 'utf8')).toBe(before);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
