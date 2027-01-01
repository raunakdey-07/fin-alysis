import type { MetadataRoute } from 'next';
import { MARKET_URLS } from '@/components/home/early-requests';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://fin-alysis.vercel.app';

/**
 * A crawler draws the page like a browser, but does not ask an address that is
 * disallowed here. With all of /api/ closed, Google saw a front page saying that the
 * market and the news could not be read. So the two requests of that page are open,
 * as written, and no company's: those would ask the sources about thousands of them.
 */
export const OPEN_TO_CRAWLERS = [MARKET_URLS.figures, MARKET_URLS.news];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        // The longest rule that matches wins, and `$` ends the address.
        allow: ['/', ...OPEN_TO_CRAWLERS.map((url) => `${url}$`)],
        disallow: ['/api/'],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
