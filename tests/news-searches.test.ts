/**
 * #109: two searches went to Google News at the same moment, one was refused,
 * and the page showed a warning above eight good headlines.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cache from '@/lib/cache';
import { getNews } from '@/lib/sentiment';
import { forgetPauses } from '@/lib/utils/ask-provider';

const CONTEXT = { symbol: 'TATASTEEL', companyName: 'Tata Steel Limited', aliases: ['tatasteel', 'tata steel'] };
const EVENTS = ['Kalinganagar', 'Netherlands', 'Jamshedpur', 'Ludhiana', 'Rotterdam', 'Odisha', 'Meramandali', 'Thailand', 'Sukinda'];

/** A feed of `count` different stories, newest first. */
const feed = (count: number, from = 0) =>
  `<rss><channel>${EVENTS.slice(from, from + count)
    .map(
      (place, i) =>
        `<item><title>Tata Steel shares react to ${place} ${place}works update - Paper ${from + i}</title><link>https://example.com/${place}</link><pubDate>${new Date(Date.now() - (from + i) * 86_400_000 * 4).toUTCString()}</pubDate><source url="https://example.com">Paper ${from + i}</source></item>`
    )
    .join('')}</channel></rss>`;

let searches: string[] = [];
function google(byName: () => Response, byTicker: () => Response) {
  vi.stubGlobal('fetch', async (url: string) => {
    const query = new URL(String(url)).searchParams.get('q')!;
    searches.push(query);
    return query.endsWith(' stock') ? byTicker() : byName();
  });
}
const found = (count: number, from = 0) => () => new Response(feed(count, from));
const refused = () => new Response('', { status: 429 });

beforeEach(() => {
  cache.clear();
  forgetPauses();
  searches = [];
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  cache.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('searching Google News', () => {
  it('asks once when the first search fills the list', async () => {
    google(found(8), refused);
    const news = await getNews(CONTEXT);
    expect(searches).toEqual(['"Tata Steel"']);
    expect(news.items).toHaveLength(8);
    expect(news.provenance.warnings).toBeUndefined();
  });

  it('asks again when places are left, and joins the two', async () => {
    google(found(5), found(4, 5));
    const news = await getNews(CONTEXT);
    expect(searches).toEqual(['"Tata Steel"', '"TATASTEEL" stock']);
    expect(news.items).toHaveLength(8);
  });

  it('tries the second when the first is refused, and warns of nothing if it fills the list', async () => {
    google(refused, found(8));
    const news = await getNews(CONTEXT);
    expect(news.items).toHaveLength(8);
    expect(news.provenance.warnings).toBeUndefined();
  });

  it('warns when the list is short because a search was refused', async () => {
    google(found(3), refused);
    const news = await getNews(CONTEXT);
    expect(news.items).toHaveLength(3);
    expect(news.provenance.warnings).toHaveLength(1);
  });

  it('tells no answer from no headlines', async () => {
    google(refused, refused);
    expect((await getNews(CONTEXT)).state).toBe('unavailable');
    cache.clear();
    forgetPauses();
    google(found(0), found(0));
    expect((await getNews(CONTEXT)).state).toBe('empty');
  });

  it('asks once for the market', async () => {
    google(found(0), refused);
    await getNews(null);
    expect(searches).toHaveLength(1);
  });
});
