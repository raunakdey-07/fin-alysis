/**
 * #60: the page blamed both data sources for a rate limit, a server error or a
 * timeout, and a timeout page threw away good news.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  describeLoadFailure,
  keptAnswer,
  loadAnswer,
  loadIfSlow,
  loadThenRefresh,
  PATIENCE_MS,
  readApiBody,
} from '@/components/home/page-load';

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

/** Both of a company page's requests, side by side as the page sends them. */
async function run(fetchImpl: typeof fetch, signal = new AbortController().signal) {
  const options = { signal, fetchImpl, wait: async () => undefined };
  const [figures, news] = await Promise.all([
    loadAnswer<unknown>(URLS.metrics, options),
    loadAnswer<{ items: unknown[] }>(URLS.news, options),
  ]);
  if (!figures || !news) return null;
  return {
    metrics: figures.data,
    metricsErrorCode: figures.errorCode,
    retryAfterSeconds: figures.retryAfterSeconds,
    news: news.data,
  };
}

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
    expect(text.detail).toMatch(/asks again by itself in 42 seconds\.$/);
    expect(`${text.title} ${text.detail}`).not.toMatch(/did not answer|names the source/);
  });

  it('falls back to "a minute" without a Retry-After header', () => {
    expect(describeLoadFailure('ITC', 'RATE_LIMITED', null).detail).toMatch(/asks again by itself in a minute\.$/);
    expect(describeLoadFailure('ITC', 'RATE_LIMITED', 1).detail).toMatch(/asks again by itself in 1 second\.$/);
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

describe('an old copy from the CDN', () => {
  const copy = (price: number, age?: number) => () =>
    json(200, { success: true, data: { price }, timestamp: 't' }, age === undefined ? {} : { age: String(age) });
  const isOld = (_: unknown, ageMs: number) => ageMs > 600_000;

  /** A new address each time, so nothing is left over from the last test. */
  let visit = 0;
  async function show(answers: (() => Response)[], url = `/api/metrics?symbol=T${(visit += 1)}`, freshMs = 120_000) {
    const { fetchImpl, calls } = stubFetch({ metrics: answers, news: [] });
    const shown: [unknown, boolean][] = [];
    const waits: number[] = [];
    await loadThenRefresh<{ price: number }>(
      url,
      { signal: new AbortController().signal, fetchImpl, wait: async (ms) => void waits.push(ms) },
      { freshMs, isOld, show: (answer, old) => shown.push([answer.data?.price, old]) }
    );
    return { shown, calls: calls.metrics, waits };
  }
  const down = () => failure(503, 'DATA_UNAVAILABLE');

  it('is shown at once, marked old, then replaced', async () => {
    const { shown, waits } = await show([copy(400, 72_000), copy(410)]);
    expect(shown).toEqual([[400, true], [410, false]]);
    expect(waits).toEqual([3000]);
  });

  it('is asked for only once when it is recent', async () => {
    expect(await show([copy(400, 90)])).toMatchObject({ shown: [[400, false]], calls: 1 });
  });

  it('stays, still marked, when nothing newer comes', async () => {
    expect(await show([copy(400, 72_000), down, down])).toMatchObject({ shown: [[400, true]], calls: 3 });
  });

  it('shows a first failure instead of waiting for a better answer', async () => {
    expect(await show([down])).toMatchObject({ shown: [[undefined, false]], calls: 1 });
  });

  describe('an answer that only says the news source did not reply', () => {
    type News = { state: string; items: string[] };
    const answer = (status: number, state: string, items: string[] = []) => () =>
      json(status, {
        success: status === 200,
        data: { state, items },
        ...(status === 200 ? {} : { errorCode: 'DATA_UNAVAILABLE' }),
        timestamp: 't',
      });
    async function news(url: string, responses: (() => Response)[], freshMs = 240_000) {
      const { fetchImpl, calls } = stubFetch({ metrics: [], news: responses });
      const shown: string[] = [];
      await loadThenRefresh<News>(
        url,
        { signal: new AbortController().signal, fetchImpl, wait: async () => undefined },
        {
          freshMs,
          isOld: () => false,
          failed: (data) => data.state === 'unavailable',
          fillGaps: (next, last) => (next.state === 'unavailable' ? last : next),
          show: (one) => shown.push(`${one.data?.state} ${one.data?.items.length}`),
        }
      );
      return { shown, calls: calls.news };
    }

    it('is shown, not kept, and not asked for again at once', async () => {
      const url = '/api/news?symbol=REFUSED';
      expect(await news(url, [answer(503, 'unavailable')])).toEqual({ shown: ['unavailable 0'], calls: 1 });
      expect(keptAnswer(url)).toBeNull();
      expect(await news(url, [answer(200, 'ok', ['a'])])).toEqual({ shown: ['ok 1'], calls: 1 });
    });
    it('does not take headlines off the page', async () => {
      const url = '/api/news?symbol=HELD';
      await news(url, [answer(200, 'ok', ['a', 'b'])]);
      expect(await news(url, [answer(503, 'unavailable')], 0)).toEqual({ shown: ['ok 2', 'ok 2'], calls: 1 });
    });
  });

  describe('going back to a page', () => {
    it('shows the kept answer without asking again', async () => {
      await show([copy(400)], '/api/metrics?symbol=BACK');
      expect(await show([copy(999)], '/api/metrics?symbol=BACK')).toMatchObject({ shown: [[400, false]], calls: 0 });
    });

    it('shows it and asks once when it is no longer fresh', async () => {
      await show([copy(400)], '/api/metrics?symbol=LATER');
      expect(await show([copy(410)], '/api/metrics?symbol=LATER', 0)).toMatchObject({
        shown: [[400, false], [410, false]],
        calls: 1,
      });
    });

    it('keeps it on screen when the new request fails, and does not insist', async () => {
      await show([copy(400)], '/api/metrics?symbol=FAILS');
      expect(await show([down], '/api/metrics?symbol=FAILS', 0)).toMatchObject({ shown: [[400, false]], calls: 1 });
    });

    it('does not keep a failure', async () => {
      await show([down], '/api/metrics?symbol=NEVER');
      expect(await show([copy(400)], '/api/metrics?symbol=NEVER')).toMatchObject({ shown: [[400, false]], calls: 1 });
    });

    it('counts the time in the tab towards its age', async () => {
      await show([copy(400, 500)], '/api/metrics?symbol=AGES');
      expect(keptAnswer('/api/metrics?symbol=AGES', Date.now() + 200_000)!.ageMs).toBeGreaterThan(699_000);
    });
  });

  describe('a rate limit', () => {
    const limited = () => failure(429, 'RATE_LIMITED', { 'Retry-After': '42' });

    it('is waited out, and asked about once more', async () => {
      const { shown, waits } = await show([limited, copy(400)]);
      expect(shown).toEqual([[undefined, false], [400, false]]);
      expect(waits).toEqual([42_500]);
    });

    it('never makes the page ask more than twice', async () => {
      expect((await show([limited])).calls).toBe(2);
    });
  });
});

describe('the name in the stock list', () => {
  it('arrives with a failure too', async () => {
    const fetchImpl = (async () =>
      json(503, { success: false, data: null, errorCode: 'DATA_UNAVAILABLE', listedName: 'ITC Limited' })) as typeof fetch;
    const answer = await loadAnswer(URLS.metrics, { signal: new AbortController().signal, fetchImpl });
    expect(answer).toMatchObject({ data: null, listedName: 'ITC Limited' });
  });
});

describe('the price, while the company figures take long', () => {
  const PRICE = { success: true, data: { price: 304 }, listedName: 'ITC Limited', timestamp: 't' };

  /** `waiting` says, each time it is asked, whether the whole answer is still missing. */
  async function run(waiting: boolean[], reply = () => json(200, PRICE)) {
    const fetchImpl = vi.fn(async () => reply()) as unknown as typeof fetch;
    const shown: unknown[] = [];
    const waits: number[] = [];
    await loadIfSlow<{ price: number }>(
      '/api/nse/quote?symbol=ITC',
      { signal: new AbortController().signal, fetchImpl, wait: async (ms) => void waits.push(ms) },
      () => waiting.shift() ?? false,
      (answer) => shown.push([answer.data?.price, answer.listedName])
    );
    return { shown, waits, asked: vi.mocked(fetchImpl).mock.calls.length };
  }

  it('is asked for by itself, and shown with the company name', async () => {
    expect(await run([true, true])).toEqual({ shown: [[304, 'ITC Limited']], waits: [PATIENCE_MS], asked: 1 });
  });
  it('costs no request when the whole answer was quick', async () => {
    expect(await run([false])).toMatchObject({ shown: [], asked: 0 });
  });
  it('does not replace the whole answer when that arrives first', async () => {
    expect(await run([true, false])).toMatchObject({ shown: [], asked: 1 });
  });
  it('shows nothing when it is not there either', async () => {
    expect(await run([true, true], () => failure(503, 'PRICE_UNAVAILABLE'))).toMatchObject({ shown: [] });
  });
});
