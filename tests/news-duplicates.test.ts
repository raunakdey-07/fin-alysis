/**
 * #65: reposts, cut-off copies, social posts and same-publisher near-duplicates
 * were each counted as separate articles.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SOCIAL_SOURCE_HOSTS,
  dedupeArticles,
  getNews,
  parseRssFeed,
  type ParsedArticle,
} from '@/lib/sentiment';
import cache from '@/lib/cache';

const HOUR = 60 * 60 * 1000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

function item(title: string, source: string, url: string | null, at: Date, id: string): string {
  return `
    <item>
      <title>${title} - ${source}</title>
      <link>https://news.google.com/rss/articles/${id}</link>
      <pubDate>${at.toUTCString()}</pubDate>
      ${url ? `<source url="${url}">${source}</source>` : `<source>${source}</source>`}
    </item>`;
}

const article = (title: string, source: string, hoursAgo: number): ParsedArticle => ({
  title,
  source,
  link: `https://example.com/${encodeURIComponent(title)}`,
  pubDate: ago(hoursAgo).toISOString(),
});

const ITC = { symbol: 'ITC.NS', companyName: 'ITC Limited', aliases: ['itc', 'itc limited'] };
const CNBC_HEADLINE = 'ITC shares are on course for their best monthly run in over two years; Is the stock now a buy?';

describe("the ITC panel from 2 Dec 2026", () => {
  beforeEach(() => cache.clear());
  afterEach(() => {
    cache.clear();
    vi.unstubAllGlobals();
  });

  it('shows the six separate stories, not eight headlines', async () => {
    const rss = `<rss><channel>
      ${item(CNBC_HEADLINE, 'CNBC TV18', 'https://www.cnbctv18.com', ago(3), 'cnbc')}
      ${item(`${CNBC_HEADLINE} - CNBC TV18`, 'LinkedIn', 'https://www.linkedin.com', ago(2), 'linkedin')}
      ${item('ITC Share Price Today at Fresh 52-Week Low, Key Metrics', 'Univest', 'https://univest.in', ago(30), 'u1')}
      ${item('ITC Share Price Today at 52-Week Low: Price and Valuation', 'Univest', 'https://univest.in', ago(26), 'u2')}
      ${item('ITC Q2 results: net profit rises 3% on cigarette volumes', 'Moneycontrol', 'https://www.moneycontrol.com', ago(50), 'm')}
      ${item('ITC shares after the Hotels demerger: what shareholders get', 'The Economic Times', 'https://economictimes.indiatimes.com', ago(70), 'e')}
      ${item('ITC shares fall 2% as FMCG stocks slide', 'Business Standard', 'https://www.business-standard.com', ago(5), 'b')}
      ${item('ITC stock goes ex-dividend after Rs 6.50 interim payout', 'Mint', 'https://www.livemint.com', ago(90), 'l')}
    </channel></rss>`;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(rss)));

    const news = await getNews(ITC);
    expect(news.items).toHaveLength(6);
    expect(news.items.filter((entry) => entry.title === CNBC_HEADLINE).map((entry) => entry.source)).toEqual([
      'CNBC TV18',
    ]);
    expect(news.items.some((entry) => entry.source === 'LinkedIn')).toBe(false);
    expect(news.items.filter((entry) => entry.source === 'Univest').map((entry) => entry.title)).toEqual([
      'ITC Share Price Today at 52-Week Low: Price and Valuation',
    ]);
  });
});

describe('social and forum posts', () => {
  it.each(SOCIAL_SOURCE_HOSTS)('drops posts from %s', (host) => {
    const feed = `<rss><channel>${item('ITC share price LIVE: stock rises 2%', 'Some Channel', `https://www.${host}/x`, ago(1), host)}</channel></rss>`;
    expect(parseRssFeed(feed)).toEqual([]);
  });

  it('drops them by name when Google gives no URL, and on subdomains', () => {
    const feed = `<rss><channel>
      ${item('ITC share price LIVE: stock rises 2%', 'YouTube', null, ago(1), 'a')}
      ${item('ITC share price LIVE: stock rises 3%', 'Clips', 'https://m.youtube.com', ago(1), 'b')}
      ${item('ITC share price LIVE: stock rises 4%', 'Business Today', 'https://www.businesstoday.in', ago(1), 'c')}
    </channel></rss>`;
    expect(parseRssFeed(feed).map((entry) => entry.source)).toEqual(['Business Today']);
  });
});

describe('dedupeArticles', () => {
  it('keeps the original over a repost that carries its publisher', () => {
    const kept = dedupeArticles([
      article(`${CNBC_HEADLINE} - CNBC TV18`, 'MSN', 1),
      article(CNBC_HEADLINE, 'CNBC TV18', 3),
    ]);
    expect(kept.map((entry) => entry.source)).toEqual(['CNBC TV18']);
  });

  it('keeps a trailing name that is not a source in the batch', () => {
    const kept = dedupeArticles([
      article('Sensex today - live updates', 'Mint', 1),
      article('Sensex today', 'Mint', 50),
    ]);
    expect(kept).toHaveLength(2);
  });

  it('treats a cut-off title as a copy of the full one, whichever is newer', () => {
    const full = "Why ITC shares are rising today: know reason behind today's rally";
    for (const [cutAgo, fullAgo] of [[1, 5], [5, 1]]) {
      const kept = dedupeArticles([
        article("Why ITC shares are rising today: know reason behind today's...", 'Zee Business', cutAgo),
        article(full, 'Zee Business', fullAgo),
      ]);
      expect(kept.map((entry) => entry.title)).toEqual([full]);
    }
    // A unicode ellipsis, and a cut mid-word.
    const kept = dedupeArticles([
      article('Why ITC shares are rising today: know reason behind tod…', 'Mint', 1),
      article(full, 'Zee Business', 5),
    ]);
    expect(kept.map((entry) => entry.title)).toEqual([full]);
  });

  it('does not treat a short cut-off title as a copy', () => {
    const kept = dedupeArticles([
      article('ITC shares jump...', 'Mint', 1),
      article('ITC shares jump 5% after results', 'Mint', 60),
    ]);
    expect(kept).toHaveLength(2);
  });

  it("keeps the newer of one publisher's near-identical pages", () => {
    const kept = dedupeArticles([
      article('ITC Share Price Today at Fresh 52-Week Low, Key Metrics', 'Univest', 30),
      article('ITC Share Price Today at 52-Week Low: Price and Valuation', 'Univest', 26),
    ]);
    expect(kept.map((entry) => entry.title)).toEqual(['ITC Share Price Today at 52-Week Low: Price and Valuation']);
  });

  it('keeps near-identical pages from different publishers, or days apart', () => {
    expect(
      dedupeArticles([
        article('ITC Share Price Today at Fresh 52-Week Low, Key Metrics', 'Univest', 30),
        article('ITC Share Price Today at 52-Week Low: Price and Valuation', 'Groww', 26),
      ])
    ).toHaveLength(2);
    expect(
      dedupeArticles([
        article('ITC Share Price Today at Fresh 52-Week Low, Key Metrics', 'Univest', 100),
        article('ITC Share Price Today at 52-Week Low: Price and Valuation', 'Univest', 26),
      ])
    ).toHaveLength(2);
  });

  it('keeps two different headlines from one publisher on one day', () => {
    const kept = dedupeArticles([
      article('ITC Q2 results: net profit rises 3% on strong cigarette volumes', 'Moneycontrol', 2),
      article('ITC shares fall after Q2 results miss analyst estimates', 'Moneycontrol', 4),
    ]);
    expect(kept).toHaveLength(2);
  });

  it('keeps alike headlines that point in opposite directions', () => {
    const kept = dedupeArticles([
      article('ITC shares rise 2% today on strong Q2 volumes', 'Mint', 2),
      article('ITC shares fall 2% today on weak Q2 volumes', 'Mint', 4),
    ]);
    expect(kept).toHaveLength(2);
  });

  it('keeps one copy of a syndicated headline, the newest', () => {
    const kept = dedupeArticles([
      article('Sebi tightens F&O rules for retail traders', 'Business Standard', 5),
      article('Sebi tightens F&O rules for retail traders', 'Deccan Herald', 2),
    ]);
    expect(kept.map((entry) => entry.source)).toEqual(['Deccan Herald']);
  });
});
