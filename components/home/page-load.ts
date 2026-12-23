/**
 * Fetching the two page requests and turning their answers into page state.
 *
 * Kept out of the page component so each failure can be tested with a stubbed
 * response (#60). Before this, an HTML body on /api/metrics (what Vercel serves
 * when a function times out) threw before the news answer was read, so good
 * headlines were thrown away and both panels blamed the news source.
 */
import type { ApiResponse, Provenance } from "@/types";

/** Why the company's figures are missing, when they are. */
export type LoadErrorCode =
  | "UNKNOWN_SYMBOL"
  | "RATE_LIMITED"
  | "DATA_UNAVAILABLE"
  | "INTERNAL_ERROR"
  | "REQUEST_FAILED"
  | (string & {});

export interface PageLoadResult<M, N> {
  metrics: M | null;
  metricsProvenance: Provenance | null;
  metricsErrorCode: LoadErrorCode | null;
  /** The company's name in the stock list, which arrives even without figures. */
  listedName: string | null;
  /** Seconds to wait, from Retry-After, when the reader was rate-limited. */
  retryAfterSeconds: number | null;
  news: N | null;
  newsProvenance: Provenance | null;
}

export interface LoadOptions {
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Wait before the single retry; replaced in tests. */
  wait?: (ms: number) => Promise<void>;
}

const RETRY_DELAY_MS = 600;

/** The response's JSON body, or null when it is not JSON (an HTML error page). */
export async function readApiBody<T>(response: Response): Promise<ApiResponse<T> | null> {
  try {
    const text = await response.text();
    const body = JSON.parse(text) as unknown;
    return body && typeof body === "object" ? (body as ApiResponse<T>) : null;
  } catch {
    return null;
  }
}

function retryAfterSeconds(response: Response): number | null {
  const header = response.headers.get("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}

/**
 * One automatic retry, without a control for the reader to press.
 *
 * A single dropped connection or a cold serverless instance should not decide
 * what the page shows, so a transport failure or a 5xx is tried once more. A
 * 503 DATA_UNAVAILABLE is not: it is the server's answer that the providers did
 * not answer, and retrying it asked both providers twice on every page view
 * during an outage.
 */
async function fetchWithRetry(url: string, options: LoadOptions): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let first: Response;
  try {
    first = await fetchImpl(url, { signal: options.signal });
  } catch (error) {
    if (options.signal.aborted) throw error;
    await wait(RETRY_DELAY_MS);
    return fetchImpl(url, { signal: options.signal });
  }

  if (first.status < 500) return first;
  if (first.status === 503) {
    const body = await readApiBody(first.clone());
    if (body?.errorCode === "DATA_UNAVAILABLE") return first;
  }

  await wait(RETRY_DELAY_MS);
  if (options.signal.aborted) return first;
  return fetchImpl(url, { signal: options.signal });
}

/**
 * Ask for the company's figures and its news, and read each answer on its own.
 *
 * Returns null when the request was aborted (the reader moved to another
 * company), so nothing is written into the page for the old one.
 */
export async function loadCompany<M, N>(
  urls: { metrics: string; news: string },
  options: LoadOptions
): Promise<PageLoadResult<M, N> | null> {
  const [metricsResponse, newsResponse] = await Promise.allSettled([
    fetchWithRetry(urls.metrics, options),
    fetchWithRetry(urls.news, options),
  ]);

  const result: PageLoadResult<M, N> = {
    metrics: null,
    metricsProvenance: null,
    metricsErrorCode: "REQUEST_FAILED",
    listedName: null,
    retryAfterSeconds: null,
    news: null,
    newsProvenance: null,
  };

  if (metricsResponse.status === "fulfilled") {
    const response = metricsResponse.value;
    const body = await readApiBody<M>(response);
    if (body) {
      result.metricsProvenance = body.provenance ?? null;
      result.listedName = body.listedName ?? null;
      result.metrics = body.success && body.data ? body.data : null;
      result.metricsErrorCode = result.metrics ? null : (body.errorCode ?? "DATA_UNAVAILABLE");
    }
    // A body that is not JSON stays REQUEST_FAILED: nothing says why.
    if (response.status === 429) {
      result.metricsErrorCode = "RATE_LIMITED";
      result.retryAfterSeconds = retryAfterSeconds(response);
    }
  }

  if (newsResponse.status === "fulfilled") {
    const body = await readApiBody<N>(newsResponse.value);
    if (body) {
      result.news = body.success && body.data ? body.data : null;
      result.newsProvenance = body.provenance ?? null;
    }
  }

  return options.signal.aborted ? null : result;
}

/**
 * What the verdict card says when no figures came back, by cause.
 *
 * It used to say "the price source and the company-figures source did not
 * answer … the status above names the source that failed" for every cause,
 * including a rate limit, where neither source was asked, and a server error,
 * where no source is named.
 */
export function describeLoadFailure(
  ticker: string,
  errorCode: LoadErrorCode | null,
  retryAfter: number | null
): { title: string; detail: string } {
  switch (errorCode) {
    case "UNKNOWN_SYMBOL":
      return {
        title: `${ticker} is not a company Fin-alysis covers`,
        detail:
          "Fin-alysis only covers the NSE tickers in its own list. Check the spelling, or try the ticker without a suffix.",
      };
    case "RATE_LIMITED":
      return {
        title: "Too many requests from this connection",
        detail: `Fin-alysis limits how often one connection can ask for data, and no source was asked this time. Try again in ${
          retryAfter && retryAfter > 0 ? `${retryAfter} ${retryAfter === 1 ? "second" : "seconds"}` : "a minute"
        }.`,
      };
    case "INTERNAL_ERROR":
    case "REQUEST_FAILED":
      return {
        title: `Fin-alysis could not answer for ${ticker}`,
        detail:
          "The request failed on Fin-alysis's side, so it says nothing about the data sources or the company. Try again shortly.",
      };
    default:
      return {
        title: `Nothing could be loaded for ${ticker}`,
        detail:
          "The price source and the company-figures source did not answer. That is a data problem, not a view about the company. The status above names the source that failed.",
      };
  }
}
