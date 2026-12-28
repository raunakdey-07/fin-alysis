/**
 * One story fills one place in the news panel, and one-word company names are
 * recognised when a headline opens with them. Headlines here are invented, to show
 * one rule each. How often the rules are wrong is in same-story-real.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getNews, matchesCompany } from '@/lib/sentiment';
import { oneHeadlinePerStory } from '@/lib/sentiment/same-story';
import cache from '@/lib/cache';

const at = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const list = (...titles: string[]) => titles.map((title, i) => ({ title, pubDate: at(i) }));
const kept = (titles: string[], names = ['Voltas']) => oneHeadlinePerStory(list(...titles), names).map((h) => h.title);

describe('one headline per story', () => {
  it('keeps the newest of several publishers telling one story', () => {
    expect(
      kept([
        'Voltas signs JV with Atomberg for AC compressors',
        'Voltas, Atomberg form joint venture to make compressors in India',
        'Voltas to hold half of Atomberg compressor venture',
        'Voltas names new finance chief',
      ])
    ).toEqual(['Voltas signs JV with Atomberg for AC compressors', 'Voltas names new finance chief']);
  });

  it('keeps two price moves on two days', () => {
    const moves = ['Voltas climbs Tuesday, outperforms market', 'Voltas climbs Monday, outperforms market'];
    expect(kept(moves)).toEqual(moves);
  });

  it('keeps a rise and a fall told in the same words', () => {
    const both = [
      'Voltas shares rise 2% as Atomberg compressor venture begins',
      'Voltas shares fall 2% as Atomberg compressor venture begins',
    ];
    expect(kept(both)).toEqual(both);
  });

  it('does not take "up to" for a rise', () => {
    const both = [
      'Voltas shares dip up to 5% as Atomberg compressor venture begins',
      'Voltas shares gain up to 5% as Atomberg compressor venture begins',
    ];
    expect(kept(both)).toEqual(both);
  });

  describe('a move of the shares', () => {
    const told = (...items: [title: string, at: string][]) =>
      oneHeadlinePerStory(items.map(([title, pubDate]) => ({ title, pubDate })), ['Voltas']).length;
    const [noon, evening, nextDay] = ['2026-12-21T06:30Z', '2026-12-21T12:30Z', '2026-12-22T06:30Z'];

    it('is one story a day, in whatever words', () => {
      expect(told(['Voltas shares surge 6%', evening], ['Why Voltas stock jumped today: it rallies 5%', noon])).toBe(1);
    });
    it('is another story the next day', () => {
      expect(told(['Voltas shares surge 6%', nextDay], ['Voltas stock rallies 5%', noon])).toBe(2);
    });
    it('is not the move of the whole market', () => {
      expect(told(['Nifty gains, Voltas among stocks to watch', evening], ['Voltas stock rallies 5%', noon])).toBe(2);
    });
  });

  it('knows a story by a long number, and by a word with or without its accents', () => {
    expect(kept(['Voltas pledges ₹13,779 crore', 'Voltas: what a 13,779-crore bet means'])).toHaveLength(1);
    expect(kept(['Voltas sells Medquímica unit', 'Voltas exits Medquimica, unit sold'])).toHaveLength(1);
  });

  it('joins a chain of headlines that each pick another detail', () => {
    const chain = [
      'Voltas picks Atomberg for compressor plant',
      'Voltas compressor plant to rise in Sanand',
      'Gujarat clears Sanand plant of Voltas',
    ];
    expect(kept([chain[0], chain[2]])).toHaveLength(2);
    expect(kept(chain)).toEqual([chain[0]]);
  });

  it('does not count the company name as something shared', () => {
    const two = ['Tata Steel wins safety award', 'Tata Steel opens Kalinganagar furnace'];
    expect(kept(two, ['Tata Steel'])).toEqual(two);
  });

  it('keeps the same words again when they come days later', () => {
    const title = 'Voltas signs compressor pact with Atomberg';
    expect(
      oneHeadlinePerStory([{ title, pubDate: at(0) }, { title: `${title} unit`, pubDate: at(24 * 5) }], ['Voltas'])
    ).toHaveLength(2);
  });
});

describe('a one-word name that opens the headline', () => {
  const company = (symbol: string, companyName: string, ...aliases: string[]) => ({ symbol, companyName, aliases });
  const NTPC = company('NTPC.NS', 'NTPC Limited', 'ntpc');
  const TITAN = company('TITAN.NS', 'Titan Company Limited', 'titan', 'titan company');
  const RELIANCE = company('RELIANCE.NS', 'Reliance Industries Limited', 'reliance', 'reliance industries');
  const IDEA = company('IDEA.NS', 'Vodafone Idea Limited', 'idea', 'vodafone idea');
  const SIEMENS = company('SIEMENS.NS', 'Siemens Limited', 'siemens');
  const KOTAK = company('KOTAKBANK.NS', 'Kotak Mahindra Bank Limited', 'kotak', 'kotak bank');

  it.each([
    ['NTPC slips Tuesday, underperforms competitors', NTPC],
    ['NTPC to set up green hydrogen hub', NTPC],
    ['Titan Raises ₹2,275 Cr via NCDs', TITAN],
    ['Titan’s new store plan', TITAN],
    ['Titan, Kalyan Jewellers gain as gold steadies', TITAN],
    ['Reliance agrees gas settlement', RELIANCE],
  ])('keeps "%s"', (headline, input) => {
    expect(matchesCompany(headline, input)).toBe(true);
  });

  it.each([
    ['RRB NTPC admit card released', NTPC],
    ['Titan Minerals raises funds for drilling', TITAN],
    ['Titan submersible inquiry opens', TITAN],
    ['Reliance on imports grows', RELIANCE],
    ['Heavy reliance on a single customer', RELIANCE],
    ['Idea to improve city traffic', IDEA],
    ['Siemens wins German rail order', SIEMENS],
    ['Kotak upgrades Orbit Motors to buy', KOTAK],
  ])('leaves out "%s"', (headline, input) => {
    expect(matchesCompany(headline, input)).toBe(false);
  });
});

describe('through getNews', () => {
  beforeEach(() => cache.clear());
  afterEach(() => {
    cache.clear();
    vi.unstubAllGlobals();
  });

  it('fills the places that copies took with other stories', async () => {
    const titles = [
      ...Array.from({ length: 8 }, (_, i) => `Voltas signs compressor venture with Atomberg, says source ${'abcdefgh'[i]}`),
      'Voltas climbs Monday, outperforms market',
      'Voltas appoints new chairman',
    ];
    const rss = `<rss><channel>${titles
      .map(
        (title, i) =>
          `<item><title>${title} - Paper ${i}</title><link>https://example.com/${i}</link><pubDate>${new Date(Date.now() - i * 3_600_000).toUTCString()}</pubDate><source url="https://example.com">Paper ${i}</source></item>`
      )
      .join('')}</channel></rss>`;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(rss)));
    const news = await getNews({ symbol: 'VOLTAS', companyName: 'Voltas Limited', aliases: ['voltas'] });
    expect(news.items.map((item) => item.title)).toEqual([titles[0], titles[8], titles[9]]);
    expect(news.tone.articleCount).toBe(3);
  });
});
