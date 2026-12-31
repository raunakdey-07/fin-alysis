/**
 * A search is compared with every company, so its length decides what it costs:
 * one very long text kept the server busy for half a minute.
 */
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/nse/search/route';
import stocks from '@/data/stocks.json';
import { MAX_QUERY_LENGTH } from '@/lib/search-query';
import { companyPart } from '@/lib/symbol-resolver';

const ask = (query: string) =>
  GET(new NextRequest(`https://fin-alysis.test/api/nse/search?${new URLSearchParams({ q: query })}`));

describe('the length of a search', () => {
  it('is refused over the limit, before any company is compared', async () => {
    const response = await ask('tata steel '.repeat(1000));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, data: [], errorCode: 'QUERY_TOO_LONG' });
  });

  it('is answered up to the limit', async () => {
    expect((await ask('x'.repeat(MAX_QUERY_LENGTH))).status).toBe(200);
    expect((await ask('x'.repeat(MAX_QUERY_LENGTH + 1))).status).toBe(400);
  });

  it('leaves room for the name of every company', () => {
    expect(Math.max(...stocks.map((entry) => entry.name.length))).toBeLessThanOrEqual(MAX_QUERY_LENGTH);
  });
});

describe('the words people add to a company', () => {
  it.each([
    ['ITC share price today', 'ITC'],
    ['ITC   Share\tPrice  NSE', 'ITC'],
    ['state bank of india results', 'state bank of india'],
    // Nothing would be left, so the first word stays.
    ['share price', 'share'],
  ])('%s is a search for %s', (query, company) => {
    expect(companyPart(query)).toBe(company);
  });

  it('are found without a pattern that slows down on a long run of spaces', () => {
    const spaces = `itc${' '.repeat(200_000)}x`;
    const started = performance.now();
    expect(companyPart(spaces)).toBe('itc x');
    // Milliseconds now. The old pattern needed many seconds for this.
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

it('CI can only read the repository', () => {
  const workflow = readFileSync(`${import.meta.dirname}/../.github/workflows/ci.yml`, 'utf8');
  expect(workflow).toMatch(/^permissions:\n {2}contents: read\n\njobs:/m);
});
