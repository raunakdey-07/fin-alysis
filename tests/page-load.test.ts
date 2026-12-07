/**
 * #60: the page blamed both data sources for a rate limit, a server error or a
 * timeout, and a timeout page threw away good news.
 */
import { describe, expect, it, vi } from 'vitest';
import { describeLoadFailure, loadCompany, readApiBody } from '@/components/home/page-load';

const URLS = { metrics: '/api/metrics?symbol=ITC', news: '/api/news?symbol=ITC&limit=8' };
const NEWS_OK = { success: true, data: { items: [{ title: 'ITC shares rise' }], state: 'ok' }, timestamp: 't' };
const METRICS_OK = { success: true, data: { price: { price: 400 } }, timestamp: 't' };

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const failure = (status: number, errorCode: string, headers: Record<string, string> = {}) =>
  json(status, { success: false, data: null, error: 'x', errorCode, timestamp: 't' }, headers);

/** A fetch that answers each URL with the next response queued for it. */
function stubFetch(answers: { metrics: (() => Response)[]; news: (() => Response)[] }) {
  const calls = { metrics: 0, news: 0 };
  const fetchImpl = vi.fn(async (url: string) => {
    const which = url.startsWith('/api/metrics') ? 'metrics' : 'news';
    const queue = answers[which];
    const next = queue[Math.min(calls[which], queue.length - 1)];
    calls[which] += 1;
    return next();
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const run = (fetchImpl: typeof fetch, signal = new AbortController().signal) =>
  loadCompany<unknown, { items: unknown[] }>(URLS, { signal, fetchImpl, wait: async () => undefined });

describe('a rate-limited reader', () => {
  it('is told to wait, with the seconds from Retry-After, and no source is blamed', async () => {
    const { fetchImpl, calls } = stubFetch({
      metrics: [() => failure(429, 'RATE_LIMITED', { 'Retry-After': '42' })],
      news: [() => json(200, NEWS_OK)],
    });
    const result = (await run(fetchImpl))!;
    expect(result.metricsErrorCode).toBe('RATE_LIMITED');
    expect(result.retryAfterSeconds).toBe(42);
    expect(calls.metrics).toBe(1);

    const text = describeLoadFailure('ITC', result.metricsErrorCode, result.retryAfterSeconds);
    expect(text.title).toBe('Too many requests from this connection');
    expect(text.detail).toMatch(/Try again in 42 seconds\.$/);
    expect(`${text.title} ${text.detail}`).not.toMatch(/did not answer|names the source/);
  });

  it('falls back to "a minute" without a Retry-After header', () => {
    expect(describeLoadFailure('ITC', 'RATE_LIMITED', null).detail).toMatch(/Try again in a minute\.$/);
    expect(describeLoadFailure('ITC', 'RATE_LIMITED', 1).detail).toMatch(/Try again in 1 second\.$/);
  });
});

describe('a server error', () => {
  it("says Fin-alysis could not answer, not that the sources didn't, after one retry", async () => {
    const { fetchImpl, calls } = stubFetch({
      metrics: [() => failure(500, 'INTERNAL_ERROR')],
      news: [() => json(200, NEWS_OK)],
    });
    const result = (await run(fetchImpl))!;
    expect(calls.metrics).toBe(2);
    expect(result.metricsErrorCode).toBe('INTERNAL_ERROR');

    const text = describeLoadFailure('ITC', result.metricsErrorCode, null);
    expect(text.title).toBe('Fin-alysis could not answer for ITC');
    expect(text.detail).not.toMatch(/did not answer|names the source/);
  });

  it('recovers when the retry succeeds', async () => {
    const { fetchImpl } = stubFetch({
      metrics: [() => failure(500, 'INTERNAL_ERROR'), () => json(200, METRICS_OK)],
      news: [() => json(200, NEWS_OK)],
    });
    const result = (await run(fetchImpl))!;
    expect(result.metricsErrorCode).toBeNull();
    expect(result.metrics).toEqual(METRICS_OK.data);
  });
});

describe('a timeout page (HTML 504) on /api/metrics', () => {
  const html = () => new Response('<html><body>An error occurred with your deployment</body></html>', { status: 504 });

  it('keeps the headlines /api/news returned', async () => {
    const { fetchImpl } = stubFetch({ metrics: [html], news: [() => json(200, NEWS_OK)] });
    const result = (await run(fetchImpl))!;
    expect(result.news).toEqual(NEWS_OK.data);
    expect(result.metrics).toBeNull();
    expect(result.metricsErrorCode).toBe('REQUEST_FAILED');
    expect(describeLoadFailure('ITC', result.metricsErrorCode, null).title).toBe('Fin-alysis could not answer for ITC');
  });

  it('reads an HTML body as no body rather than throwing', async () => {
    expect(await readApiBody(html())).toBeNull();
    expect(await readApiBody(new Response('null'))).toBeNull();
  });
});

describe('the providers not answering', () => {
  it('is not retried, and keeps the message that names the sources', async () => {
    const { fetchImpl, calls } = stubFetch({
      metrics: [() => failure(503, 'DATA_UNAVAILABLE')],
      news: [() => json(200, NEWS_OK)],
    });
    const result = (await run(fetchImpl))!;
    expect(calls.metrics).toBe(1);
    expect(result.metricsErrorCode).toBe('DATA_UNAVAILABLE');
    expect(describeLoadFailure('ITC', result.metricsErrorCode, null).detail).toMatch(
      /price source and the company-figures source did not answer/
    );
  });

  it('still retries a 503 that is not DATA_UNAVAILABLE', async () => {
    const { fetchImpl, calls } = stubFetch({
      metrics: [() => new Response('Service Unavailable', { status: 503 })],
      news: [() => json(200, NEWS_OK)],
    });
    await run(fetchImpl);
    expect(calls.metrics).toBe(2);
  });
});

describe('a dropped connection', () => {
  it('is retried once and then reported as REQUEST_FAILED', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.startsWith('/api/metrics')) throw new TypeError('Failed to fetch');
      return json(200, NEWS_OK);
    }) as unknown as typeof fetch;
    const result = (await run(fetchImpl))!;
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(result.metricsErrorCode).toBe('REQUEST_FAILED');
    expect(result.news).toEqual(NEWS_OK.data);
  });
});

describe('an aborted request', () => {
  it('writes nothing for the company the reader left', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async () => {
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    }) as unknown as typeof fetch;
    expect(await run(fetchImpl, controller.signal)).toBeNull();
  });
});

describe('the unknown-ticker and success cases', () => {
  it('keeps the unknown-ticker message', async () => {
    const { fetchImpl } = stubFetch({ metrics: [() => failure(404, 'UNKNOWN_SYMBOL')], news: [() => failure(404, 'UNKNOWN_SYMBOL')] });
    const result = (await run(fetchImpl))!;
    expect(result.metricsErrorCode).toBe('UNKNOWN_SYMBOL');
    expect(describeLoadFailure('FOO', result.metricsErrorCode, null).title).toBe('FOO is not a company Fin-alysis covers');
  });

  it('passes both answers through when both succeed', async () => {
    const { fetchImpl } = stubFetch({ metrics: [() => json(200, METRICS_OK)], news: [() => json(200, NEWS_OK)] });
    const result = (await run(fetchImpl))!;
    expect(result).toMatchObject({ metrics: METRICS_OK.data, metricsErrorCode: null, news: NEWS_OK.data });
  });
});
