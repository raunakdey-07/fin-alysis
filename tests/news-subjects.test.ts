/**
 * Two things the 8 Dec recording showed in the news panel:
 * - a TCS headline from a source named in Arabic (شبكة تواصل الإخبارية);
 * - an ITC headline about Happiest Minds ("… ₹1,330 Crore ITC Deal") that
 *   counted toward ITC's tone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aboutAnotherCompany, getNews, isMostlyLatin, matchesCompany, parseRssFeed } from '@/lib/sentiment';
import cache from '@/lib/cache';

const ITC = { symbol: 'ITC.NS', companyName: 'ITC Limited', aliases: ['itc', 'itc limited', 'itc ltd'] };
const TCS = {
  symbol: 'TCS.NS',
  companyName: 'Tata Consultancy Services Limited',
  aliases: ['tcs', 'tata consultancy', 'tata consultancy services'],
};

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toUTCString();
const item = (title: string, source: string, id: string, hours = 2) => `
  <item>
    <title>${title} - ${source}</title>
    <link>https://news.google.com/rss/articles/${id}</link>
    <pubDate>${hoursAgo(hours)}</pubDate>
    <source url="https://example.com/${id}">${source}</source>
  </item>`;

describe('sources and headlines not written in Latin script', () => {
  it('drops a source named in Arabic, Devanagari or another script', () => {
    const feed = `<rss><channel>
      ${item('TCS shares rise 2% after strong Q3 deal wins', 'شبكة تواصل الإخبارية', 'ar')}
      ${item('TCS shares rise 2% on order wins', 'दैनिक भास्कर', 'hi')}
      ${item('TCS shares rise 2% as orders pick up', 'Moneycontrol', 'mc')}
      ${item('TCS stock: what brokers say after Q3', 'Économie Matin', 'fr')}
    </channel></rss>`;
    expect(parseRssFeed(feed).map((article) => article.source)).toEqual(['Moneycontrol', 'Économie Matin']);
  });

  it('drops a headline written mostly in another script', () => {
    const feed = `<rss><channel>
      ${item('टीसीएस के शेयर में तेजी, TCS', 'Zee Business', 'zb')}
      ${item('TCS शेयर: ₹4,000 के पार', 'Zee Business', 'zb2')}
      ${item('TCS shares cross ₹4,000', 'Zee Business', 'zb3')}
    </channel></rss>`;
    expect(parseRssFeed(feed).map((article) => article.title)).toEqual(['TCS shares cross ₹4,000']);
  });

  it('counts letters only, so digits, symbols and accents do not decide', () => {
    expect(isMostlyLatin('9to5Mac')).toBe(true);
    expect(isMostlyLatin('₹1,330 crore')).toBe(true);
    expect(isMostlyLatin('Économie Matin')).toBe(true);
    expect(isMostlyLatin('2026')).toBe(true);
    expect(isMostlyLatin('شبكة تواصل الإخبارية')).toBe(false);
    expect(isMostlyLatin('TCS शेयर')).toBe(false);
  });
});

describe('a headline about another listed company', () => {
  it.each([
    'Happiest Minds Shares Jump on ₹1,330 Crore ITC Deal',
    'Why Happiest Minds Fell 11% After ₹1,330 Crore ITC Deal',
    'Happiest Minds Technologies stock slides as ₹1,330 crore ITC deal disappoints',
  ])('leaves "%s" out of ITC', (headline) => {
    // It does name ITC beside a market word, so the old rule counted it.
    expect(matchesCompany(headline, ITC)).toBe(true);
    expect(aboutAnotherCompany(headline, ITC)).toBe(true);
  });

  it.each([
    'ITC Share Price Gains Over 3%, Happiest Minds Falls Over 11% on ₹1,330 Crore Deal',
    "ITC's shares rise after its ₹1,330 crore Happiest Minds deal",
    'Happiest Minds deal: ITC shares rise 3% on ₹1,330 crore buy',
    'ITC Q2 results: profit rises 3% on cigarette volumes',
    'ITC Hotels demerger: ITC shares to watch',
  ])('keeps "%s" for ITC', (headline) => {
    expect(aboutAnotherCompany(headline, ITC)).toBe(false);
  });

  it('works on multi-word names and leaves single words alone', () => {
    expect(aboutAnotherCompany('Tata Motors gains as TCS deal boosts sentiment', TCS)).toBe(true);
    // "Reliance" alone is also an ordinary word, so it does not count.
    expect(aboutAnotherCompany('Reliance on cloud deals lifts TCS crore orders', TCS)).toBe(false);
    expect(aboutAnotherCompany('TCS shares rise; Tata Motors falls', TCS)).toBe(false);
  });
});

describe('through getNews', () => {
  beforeEach(() => cache.clear());
  afterEach(() => {
    cache.clear();
    vi.unstubAllGlobals();
  });

  it("keeps both out of the panel and the tone", async () => {
    const rss = `<rss><channel>
      ${item('Happiest Minds Shares Plunge 11% After ₹1,330 Crore ITC Deal', 'Business Today', 'hm', 3)}
      ${item('ITC shares rise 2% after strong quarterly profit', 'شبكة تواصل الإخبارية', 'ar', 4)}
      ${item('ITC shares rise 2% after strong quarterly profit', 'Mint', 'mint', 5)}
    </channel></rss>`;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(rss)));
    const news = await getNews(ITC);
    expect(news.items.map((entry) => entry.source)).toEqual(['Mint']);
  });
});
