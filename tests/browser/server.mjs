/**
 * The built app, with stand-ins for the sites it reads. Nothing leaves this machine.
 *
 *   PORT=3601 PROVIDERS=answer node tests/browser/server.mjs
 *
 * With PROVIDERS=refuse, every source answers "too many requests".
 */
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SCREENER_PROFITABLE } from '../fixtures/screener.ts';

const built = path.resolve(import.meta.dirname, '../../.next');
if (!existsSync(path.join(built, 'standalone/server.js'))) {
  console.error('There is no build. Run "pnpm build" first.');
  process.exit(1);
}

// A copy for each server, because the app keeps what it has read in its own folder.
const app = mkdtempSync(path.join(tmpdir(), 'fin-alysis-browser-'));
process.on('exit', () => rmSync(app, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
cpSync(path.join(built, 'standalone'), app, { recursive: true, verbatimSymlinks: true });
cpSync(path.join(built, 'static'), path.join(app, '.next/static'), { recursive: true });

const json = (body) => Response.json(body);
const seconds = () => Math.floor(Date.now() / 1000);

/** Yahoo's answer for an index: a level, its move, and a line through the day. */
const indexSession = (symbol) => ({
  chart: {
    result: [
      {
        meta: { symbol, regularMarketPrice: 25_100, fulldayChange: 100, regularMarketTime: seconds() },
        timestamp: Array.from({ length: 20 }, (_, i) => seconds() - (20 - i) * 300),
        indicators: { quote: [{ close: Array.from({ length: 20 }, (_, i) => 25_000 + i * 5) }] },
      },
    ],
  },
});

/** And for a share: ₹160, up 1.2%. */
const share = (symbol) => ({
  chart: {
    result: [
      {
        meta: {
          symbol,
          currency: 'INR',
          exchangeTimezoneName: 'Asia/Kolkata',
          regularMarketPrice: 160,
          regularMarketChangePercent: 1.2,
          regularMarketTime: seconds(),
          fiftyTwoWeekHigh: 180,
          fiftyTwoWeekLow: 120,
        },
        indicators: { quote: [{ close: [150, 152, 155, 158, 160] }] },
      },
    ],
  },
});

/** Every second share rises and the others fall. */
const moves = (symbols) =>
  Object.fromEntries(
    symbols.map((symbol, i) => [
      symbol,
      { fulldayPrice: 100 + i, fulldayChangePercent: i % 2 ? -1 - i / 10 : 1 + i / 10, timestamp: [seconds()] },
    ])
  );

/** The page of every company is Reliance's, under these names. */
const NAMES = { TATASTEEL: 'Tata Steel Ltd', INFY: 'Infosys Ltd' };

const EVENTS = [
  'opens Kalinganagar furnace',
  'names new finance chief',
  'signs Rotterdam hydrogen pact',
  'wins Jamshedpur land case',
  'starts Ludhiana scrap plant',
  'settles Odisha royalty claim',
];
const feed = () =>
  `<rss><channel>${EVENTS.map(
    (event, i) =>
      `<item><title>Tata Steel ${event} - Paper ${i}</title><link>https://example.com/${i}</link>` +
      `<pubDate>${new Date(Date.now() - i * 3_600_000).toUTCString()}</pubDate>` +
      `<source url="https://example.com">Paper ${i}</source></item>`
  ).join('')}</channel></rss>`;

function answer(url) {
  if (url.hostname === 'query1.finance.yahoo.com') {
    const symbols = url.searchParams.get('symbols');
    if (symbols) return json(moves(symbols.split(',')));
    const symbol = decodeURIComponent(url.pathname.split('/').at(-1));
    return json(symbol.startsWith('^') ? indexSession(symbol) : share(symbol));
  }
  if (url.hostname === 'www.screener.in') {
    const name = NAMES[url.pathname.split('/')[2]] ?? 'Some Company Ltd';
    return new Response(SCREENER_PROFITABLE.replace('Reliance Industries Ltd', name));
  }
  if (url.hostname === 'news.google.com') return new Response(feed());
  // BSE publishes its file after the close; until then it is not found.
  if (url.hostname === 'www.bseindia.com') return new Response('', { status: 404 });
  throw new Error(`The browser tests have no stand-in for ${url.hostname}`);
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(String(input?.url ?? input));
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return realFetch(input, options);
  if (process.env.PROVIDERS === 'refuse') return new Response('Too Many Requests', { status: 429 });
  return answer(url);
};

Object.assign(process.env, {
  NODE_ENV: 'production',
  HOSTNAME: '127.0.0.1',
  // As on Vercel, each reader has a limit of their own, by address.
  VERCEL: '1',
});
await import(pathToFileURL(path.join(app, 'server.js')).href);
