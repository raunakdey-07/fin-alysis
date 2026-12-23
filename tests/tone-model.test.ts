/**
 * The headline tone model: what it is given, what it answers, and what happens
 * when it cannot run. The headlines here are invented.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { companyNames, scoreHeadline } from '@/lib/sentiment';
import { directionOf, readHeadlines } from '@/lib/sentiment/tone-model';
import { maskCompany } from '@/lib/sentiment/tone-text';
import { WordPiece } from '@/lib/sentiment/wordpiece';

describe('what the model is given', () => {
  it('hides the company, so a headline is read for that company', () => {
    const headline = 'Acme Motors gains as Zenith Tyres falls';
    expect(maskCompany(headline, ['Acme Motors'])).toBe('[MASK] gains as Zenith Tyres falls');
    expect(maskCompany(headline, ['Zenith Tyres'])).toBe('Acme Motors gains as [MASK] falls');
  });

  it('uses the longest name that matches, in any case', () => {
    expect(maskCompany('ACME MOTORS LTD wins order', ['Acme', 'Acme Motors Ltd'])).toBe('[MASK] wins order');
  });

  it('does not hide part of another word or name', () => {
    expect(maskCompany('Result season: M&M and ITCH rise', ['LT', 'M', 'ITC'])).toBe('Result season: M&M and ITCH rise');
  });

  it('knows a company by its name, its ticker and its other names', () => {
    expect(companyNames({ symbol: 'ACME.NS', companyName: 'Acme Motors Limited', aliases: ['Acme Auto'] })).toEqual([
      'Acme Motors Limited',
      'Acme Motors',
      'ACME',
      'Acme Auto',
    ]);
    expect(companyNames(null)).toEqual([]);
  });

  // Ids from the tokeniser the model was trained with.
  it.each([
    ['[MASK] shares fall 3.5% after Q2 results', [101, 103, 6661, 2991, 1017, 1012, 1019, 1003, 2044, 1053, 2475, 3463, 102]],
    ['Café’s ₹5,000-crore deal', [101, 7668, 1521, 1055, 1576, 2629, 1010, 2199, 1011, 21665, 3066, 102]],
    ["[MASK]'s €2bn (ex-tax) offer", [101, 103, 1005, 1055, 1574, 2475, 24700, 1006, 4654, 1011, 4171, 1007, 3749, 102]],
    ['unrecognisably', [101, 4895, 2890, 3597, 29076, 3736, 6321, 102]],
  ])('splits %s as the original tokeniser does', (text, ids) => {
    const tokens = new WordPiece(readFileSync('lib/sentiment/model/vocab.txt', 'utf8'));
    expect(tokens.encode(text, 48)).toEqual(ids);
  });

  it('cuts a long headline and keeps its end marker', () => {
    const tokens = new WordPiece(readFileSync('lib/sentiment/model/vocab.txt', 'utf8'));
    const ids = tokens.encode('profit '.repeat(100), 48);
    expect(ids).toHaveLength(48);
    expect(ids.at(-1)).toBe(102);
  });
});

describe('what the model answers', () => {
  it('needs one direction to be clearly likelier than the other', () => {
    expect(directionOf([0, 0, 5])).toBe(1);
    expect(directionOf([5, 0, 0])).toBe(-1);
    expect(directionOf([0, 5, 0])).toBe(0);
    expect(directionOf([2, 0, 2.2])).toBe(0);
  });

  it('reads headlines whose direction is not in any one word', async () => {
    const headlines = [
      ['Regulator bars Acme Motors from taking new customers', -1],
      ['Lenders turn away from Acme Motors', -1],
      ['Acme Motors recalls 40,000 cars over brake fault', -1],
      ['Acme Motors shares double in six months', 1],
      ['Acme Motors to hold its annual meeting on Friday', 0],
    ] as const;
    expect(headlines.map(([text]) => scoreHeadline(text))).toEqual(headlines.map(() => 0));
    expect(await readHeadlines(headlines.map(([text]) => text), ['Acme Motors'])).toEqual(
      headlines.map(([, direction]) => direction)
    );
  });

  // Training on many neutral "Q2 results: date and time" headlines once made it
  // read real results as neutral too.
  it.each([
    ['Acme Motors Q2 Results: Net profit rises 31% to Rs 888 crore, revenue up 16%', 1],
    ['Acme Motors Q4 FY27 results: PAT climbs 12%, margins expand', 1],
    ['Acme Motors Q3 results: Profit plunges 40% YoY on higher costs', -1],
    ['Acme Motors Q1 FY27 results: PAT drops 9%, margins shrink', -1],
    ['Acme Motors Q3 results on January 16: time, dividend and what to expect', 0],
  ])('reads results: "%s"', async (headline, direction) => {
    expect(await readHeadlines([headline], ['Acme Motors'])).toEqual([direction]);
  });

  it('reads a headline the same way alone and among others', async () => {
    const headline = 'Acme Motors profit doubles on record sales';
    const others = ['Acme Motors to hold its annual meeting on Friday', 'Acme Motors shares slump 9%', headline];
    const [alone] = (await readHeadlines([headline], ['Acme Motors']))!;
    expect((await readHeadlines(others, ['Acme Motors']))!.at(-1)).toBe(alone);
  });
});

describe('the news it feeds', () => {
  const item = (title: string, i: number) =>
    `<item><title>${title} - Paper ${i}</title><link>https://example.com/${i}</link><pubDate>${new Date(Date.now() - i * 3_600_000).toUTCString()}</pubDate><source url="https://example.com">Paper ${i}</source></item>`;
  const rss = `<rss><channel>${[
    'Tata Steel profit surges on record sales',
    'Tata Steel shares slump 9%',
    'Tata Steel to hold its annual meeting on Friday',
  ]
    .map(item)
    .join('')}</channel></rss>`;
  const context = { symbol: 'TATASTEEL', companyName: 'Tata Steel Limited', aliases: [] };

  beforeEach(() => {
    vi.resetModules();
    vi.doUnmock('node:fs/promises');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(rss)));
  });

  it('says the model read the headlines, on a fresh answer and on a cached one', async () => {
    const { getNews } = await import('@/lib/sentiment');
    const fresh = await getNews(context);
    expect(fresh.toneMethod).toBe('model');
    expect(fresh.items.map((entry) => entry.sentimentScore)).toEqual([1, -1, 0]);
    const cached = await getNews(context);
    expect(cached.provenance.cacheHit).toBe(true);
    expect(cached.toneMethod).toBe('model');
  });

  it('falls back to the word list and says so when the model does not load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.doMock('node:fs/promises', () => ({ readFile: () => Promise.reject(new Error('no such file')) }));
    const { getNews } = await import('@/lib/sentiment');
    const result = await getNews(context);
    expect(result.toneMethod).toBe('word-list');
    expect(result.items.map((entry) => Math.sign(entry.sentimentScore ?? 0))).toEqual([1, -1, 0]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('word list'));
    warn.mockRestore();
  });
});
