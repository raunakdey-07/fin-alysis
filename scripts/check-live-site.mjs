#!/usr/bin/env node
/**
 * Is the live site still getting its data?
 *
 *   node scripts/check-live-site.mjs [--site https://...] [--summary file.md]
 *
 * `pnpm test` reads stored fixtures and the pages answer 200 whatever happens,
 * so nothing noticed that the daily price job had no CRON_SECRET, and nothing
 * would notice Screener.in changing its markup. This asks the deployed site for
 * what a visitor sees. It writes nothing and needs no secret.
 *
 * Exit code 0 when all is well, 1 when something needs a person.
 */
import { appendFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

/** Large names across sectors. Three a day, so caches do not hide a change. */
const SYMBOLS = ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ITC', 'LT', 'SBIN', 'TATASTEEL', 'BHARTIARTL'];
const PER_RUN = 3;

/** The longest run of closed days on NSE is under a week. */
const MAX_QUOTE_AGE_DAYS = 7;
const DAY_MS = 86_400_000;
/**
 * Figures are stored for a day and refreshed behind the stored copy. So the
 * first question can get an old reading, and the second, asked after the retry
 * delay, gets the new one, unless reading them has stopped working.
 */
const MAX_FIGURES_AGE_DAYS = 2;

const { values } = parseArgs({
  options: {
    site: { type: 'string', default: 'https://fin-alysis.vercel.app' },
    summary: { type: 'string' },
    'retry-delay': { type: 'string', default: '20000' },
  },
});

const today = Math.floor(Date.now() / DAY_MS);
const symbols = Array.from(
  { length: PER_RUN },
  (_, index) => SYMBOLS[(today * PER_RUN + index) % SYMBOLS.length]
);

async function get(path) {
  // The CDN may answer with yesterday's copy while a provider is down, so ask
  // for an address it has not seen.
  const url = new URL(path, values.site);
  url.searchParams.set('check', String(Date.now()));
  const response = await fetch(url, {
    headers: { 'User-Agent': 'fin-alysis-live-check' },
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.json().catch(() => null);
  // A source that did not answer gives a 503 with whatever the others said.
  if (body === null || (!response.ok && !body.data)) {
    throw new Error(`${path} answered ${response.status}${body?.error ? `: ${body.error}` : ''}`);
  }
  return body;
}

/** Each check returns the problems it found, as sentences. */
const checks = {
  async settings() {
    const { configuration } = await get('/api/health/ready');
    const problems = [];
    if (configuration?.cronSecret !== 'configured') {
      problems.push(
        '`CRON_SECRET` is not set on the live site, so the weekday job that saves closing prices refuses to run.'
      );
    }
    if (configuration?.redis !== 'configured') {
      problems.push('`KV_REDIS_URL` is not set on the live site, so closing prices are not saved.');
    }
    return problems;
  },

  async figures() {
    const noPrice = [];
    const noFigures = [];
    const failed = [];
    for (const symbol of symbols) {
      const answer = await get(`/api/metrics?symbol=${symbol}`).catch((error) => {
        failed.push(error.message);
      });
      if (!answer) continue;
      const { data } = answer;
      const age = (Date.now() - Date.parse(data?.quote?.quotedAt)) / DAY_MS;
      if (!(data?.quote?.price > 0) || !(age <= MAX_QUOTE_AGE_DAYS)) noPrice.push(symbol);
      const figures = data?.fundamentals;
      const figuresAge = (Date.now() - Date.parse(figures?.fetchedAt)) / DAY_MS;
      if (
        ![figures?.peRatio, figures?.bookValue, figures?.roe].some(Number.isFinite) ||
        !(figuresAge <= MAX_FIGURES_AGE_DAYS)
      ) {
        noFigures.push(symbol);
      }
    }
    // One company can be missing for its own reasons. Most of them cannot.
    const problems = failed.length * 2 > symbols.length ? [failed[0]] : [];
    if (noPrice.length * 2 > symbols.length) {
      problems.push(`No price from the last ${MAX_QUOTE_AGE_DAYS} days for ${noPrice.join(', ')} (Yahoo Finance).`);
    }
    if (noFigures.length * 2 > symbols.length) {
      problems.push(
        `No company figures from the last ${MAX_FIGURES_AGE_DAYS} days for ${noFigures.join(', ')} (Screener.in). If its pages changed, \`pnpm run check:providers\` says where.`
      );
    }
    return problems;
  },

  async sensexClose() {
    const { data } = await get('/api/market');
    const sensex = data?.indices?.find((index) => index.symbol === '^BSESN');
    // BSE publishes the file within about an hour and a half of the close.
    const waited = Date.now() - Date.parse(sensex?.quotedAt) > 2 * 60 * 60 * 1000;
    return data?.session === 'closed' && waited && sensex.official === false
      ? ["The Sensex shows its last traded level, not the official close. BSE's daily index file could not be read."]
      : [];
  },

  async news() {
    const states = [];
    for (const symbol of symbols) {
      const answer = await get(`/api/news?symbol=${symbol}`).catch(() => null);
      states.push(answer?.data?.state);
    }
    return states.some((state) => state === 'ok')
      ? []
      : [`No headlines for any of ${symbols.join(', ')} (Google News).`];
  },
};

async function run(check) {
  try {
    return await check();
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
}

const problems = [];
for (const [name, check] of Object.entries(checks)) {
  let found = await run(check);
  if (found.length > 0) {
    // A provider having a bad minute is not news.
    await new Promise((resolve) => setTimeout(resolve, Number(values['retry-delay'])));
    found = await run(check);
  }
  console.log(`${found.length > 0 ? 'FAIL' : 'ok  '} ${name}`);
  for (const problem of found) console.log(`     ${problem}`);
  problems.push(...found);
}

if (values.summary && problems.length > 0) {
  appendFileSync(values.summary, `${problems.map((problem) => `- ${problem}`).join('\n')}\n`);
}
process.exitCode = problems.length > 0 ? 1 : 0;
