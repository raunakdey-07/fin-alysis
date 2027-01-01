/**
 * What crawlers may ask for. Google draws the front page, so the two requests of that page
 * have to be open to it, and the ones for a company closed.
 */
import { describe, expect, it } from 'vitest';
import robots from '@/app/robots';
import { MARKET_URLS, priceUrl } from '@/components/home/early-requests';
import nextConfig from '@/next.config';

/** The longest matching rule wins, and `allow` wins a tie, as Google reads the file. */
function allowed(address: string): boolean {
  const [rule] = [robots().rules].flat();
  const longest = (rules: string | string[] | undefined) =>
    Math.max(
      -1,
      ...[rules ?? []]
        .flat()
        .filter((path) => (path.endsWith('$') ? address === path.slice(0, -1) : address.startsWith(path)))
        .map((path) => path.length)
    );
  return longest(rule.allow) >= longest(rule.disallow);
}

describe('robots.txt', () => {
  it.each(['/', '/?symbol=ITC', MARKET_URLS.figures, MARKET_URLS.news])('opens %s', (address) => {
    expect(allowed(address)).toBe(true);
  });

  it.each([
    '/api/metrics?symbol=ITC',
    '/api/news?symbol=ITC&limit=8',
    priceUrl('ITC'),
    '/api/nse/search?q=itc',
    '/api/cron/update-prices',
    '/api/telemetry',
  ])('closes %s', (address) => {
    expect(allowed(address)).toBe(false);
  });
});

it('keeps every data address out of search results', async () => {
  const rules = await nextConfig.headers?.();
  expect(rules).toContainEqual({
    source: '/api/:path*',
    headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
  });
});
