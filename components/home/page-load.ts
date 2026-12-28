/**
 * Fetching what the page shows, one request at a time.
 *
 * Kept out of the page component so each failure can be tested with a stubbed
 * response (#60). Before this, an HTML body on /api/metrics (what Vercel serves
 * when a function times out) threw before the news answer was read, so good
 * headlines were thrown away and both panels blamed the news source.
 */
import type { ApiResponse, Peers, Provenance } from "@/types";
import { takeEarlyRequest } from "./early-requests";

/** Why the company's figures are missing, when they are. */
export type LoadErrorCode =
  | "UNKNOWN_SYMBOL"
  | "RATE_LIMITED"
  | "DATA_UNAVAILABLE"
  | "INTERNAL_ERROR"
  | "REQUEST_FAILED"
  | (string & {});

/** What came back from one request. */
export interface Answer<T> {
  data: T | null;
  provenance: Provenance | null;
  errorCode: LoadErrorCode | null;
  /** The company's name in the stock list, which arrives even without figures. */
  listedName: string | null;
  /** Others like it, from the same lists. */
  peers?: Peers | null;
  /** Seconds to wait, from Retry-After, when the reader was rate-limited. */
  retryAfterSeconds: number | null;
  /** How long the CDN has held this copy. Zero when the server just answered. */
  ageMs: number;
}

export interface LoadOptions {
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Replaced in tests. */
  wait?: (ms: number) => Promise<void>;
}

const RETRY_DELAY_MS = 600;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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
 * during an outage. Nor is a 503 that carries what the other sources said.
 */
async function fetchWithRetry(url: string, options: LoadOptions): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const wait = options.wait ?? pause;

  let first: Response;
  try {
    first = await (takeEarlyRequest(url) ?? fetchImpl(url, { signal: options.signal }));
  } catch (error) {
    if (options.signal.aborted) throw error;
    await wait(RETRY_DELAY_MS);
    return fetchImpl(url, { signal: options.signal });
  }

  if (first.status < 500) return first;
  if (first.status === 503) {
    const body = await readApiBody(first.clone());
    if (body?.errorCode === "DATA_UNAVAILABLE" || body?.errorCode === "PARTIAL_DATA") return first;
  }

  await wait(RETRY_DELAY_MS);
  if (options.signal.aborted) return first;
  return fetchImpl(url, { signal: options.signal });
}

/**
 * Ask one question and read its answer. Each is read on its own, so the page
 * can show the figures without waiting for the news, and one failing says
 * nothing about the other.
 *
 * Returns null when the request was aborted (the reader moved to another
 * company), so nothing is written into the page for the old one.
 */
export async function loadAnswer<T>(url: string, options: LoadOptions): Promise<Answer<T> | null> {
  const answer: Answer<T> = {
    data: null,
    provenance: null,
    errorCode: "REQUEST_FAILED",
    listedName: null,
    retryAfterSeconds: null,
    ageMs: 0,
  };

  const response = await fetchWithRetry(url, options).catch(() => null);
  if (options.signal.aborted) return null;
  if (!response) return answer;

  const body = await readApiBody<T>(response);
  if (body) {
    // An error can still carry the half that was found.
    answer.data = body.data ?? null;
    answer.provenance = body.provenance ?? null;
    answer.listedName = body.listedName ?? null;
    answer.peers = body.peers ?? null;
    answer.errorCode = answer.data ? null : (body.errorCode ?? "DATA_UNAVAILABLE");
  }
  // A body that is not JSON stays REQUEST_FAILED: nothing says why.
  if (response.status === 429) {
    answer.errorCode = "RATE_LIMITED";
    answer.retryAfterSeconds = retryAfterSeconds(response);
  }
  const age = Number(response.headers.get("age"));
  if (Number.isFinite(age) && age > 0) answer.ageMs = age * 1000;

  return options.signal.aborted ? null : answer;
}

/** A stored answer takes less than this, so the price is asked for alone only when it helps. */
export const PATIENCE_MS = 800;

/**
 * Ask for one part of an answer when the whole is taking long.
 *
 * A company nobody has opened lately needs one or two pages read from
 * Screener.in, which can take many seconds. Its price does not, and it is what
 * most readers came for.
 */
export async function loadIfSlow<T>(
  url: string,
  options: LoadOptions,
  stillWaiting: () => boolean,
  show: (answer: Answer<T>) => void
): Promise<void> {
  await (options.wait ?? pause)(PATIENCE_MS);
  if (options.signal.aborted || !stillWaiting()) return;
  const answer = await loadAnswer<T>(url, options);
  if (answer?.data && stillWaiting()) show(answer);
}

/** Long enough for the server to have replaced the copy it just handed out. */
const ASK_AGAIN_MS = [3000, 7000];
/** The longest a rate-limited page waits before asking again by itself. */
const LONGEST_WAIT_S = 60;
/** Answers kept in this tab. Enough for a reader's trail, small enough to forget. */
const MOST_KEPT = 40;

const kept = new Map<string, { answer: Answer<unknown>; at: number }>();

/**
 * The last good answer in this tab, with its age.
 *
 * Going back to a page the reader has just left shows it at once, and does not
 * spend one of their requests on something they were reading a minute ago.
 */
export function keptAnswer<T>(url: string, now = Date.now()): Answer<T> | null {
  const entry = kept.get(url);
  if (!entry) return null;
  return { ...(entry.answer as Answer<T>), ageMs: entry.answer.ageMs + Math.max(0, now - entry.at) };
}

function keep(url: string, answer: Answer<unknown>): void {
  kept.delete(url);
  kept.set(url, { answer, at: Date.now() });
  while (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
}

export interface Showing<T> {
  /** An answer this recent is not asked for again. */
  freshMs: number;
  /** Whether a copy is too old to pass as the current reading. */
  isOld: (data: T, ageMs: number) => boolean;
  /**
   * Whether this only says that a source did not answer. It is shown, but not
   * kept: the next question goes out instead of finding it "recent".
   */
  failed?: (data: T) => boolean;
  /** What to show when a source failed since the last answer: the parts it still had. */
  fillGaps?: (next: T, last: T) => T;
  show: (answer: Answer<T>, old: boolean) => void;
}

/**
 * Show the best answer there is at once, then replace it when a newer one comes.
 *
 * - An answer kept in this tab is shown first. If it is recent, that is all.
 * - The CDN answers from its last copy straight away and fetches a new one
 *   behind it, so an old copy is shown, marked as old, and asked for again.
 * - A failure never replaces an answer that is on screen, whole or in part.
 * - A rate-limited page asks once more, when it was told it may.
 */
export async function loadThenRefresh<T>(
  url: string,
  options: LoadOptions,
  { freshMs, isOld, failed, fillGaps, show }: Showing<T>,
): Promise<void> {
  const wait = options.wait ?? pause;
  const oldCopy = (answer: Answer<T>) => answer.data !== null && isOld(answer.data, answer.ageMs);

  const last = keptAnswer<T>(url);
  if (last) {
    show(last, oldCopy(last));
    if (last.ageMs < freshMs) return;
  }

  /** Nothing on screen, or something old: worth asking more than once. */
  let wanting = last === null || oldCopy(last);
  let shown = last !== null;
  let best: T | null = last?.data ?? null;
  let waitedForLimit = false;
  const delays = [0, ...ASK_AGAIN_MS];
  while (delays.length > 0) {
    const delay = delays.shift()!;
    if (delay > 0) await wait(delay);
    if (options.signal.aborted) return;

    const answer = await loadAnswer<T>(url, options);
    if (!answer) return;

    if (answer.data) {
      if (best && fillGaps) answer.data = fillGaps(answer.data, best);
      if (failed?.(answer.data)) {
        show(answer, false);
        return;
      }
      best = answer.data;
      keep(url, answer);
      wanting = oldCopy(answer);
      show(answer, wanting);
      shown = true;
      if (!wanting) return;
      continue;
    }

    if (!shown) show(answer, false);
    if (!wanting) return;
    if (answer.errorCode === "RATE_LIMITED" && !waitedForLimit) {
      waitedForLimit = true;
      delays.unshift(Math.min(answer.retryAfterSeconds ?? LONGEST_WAIT_S, LONGEST_WAIT_S) * 1000 + 500);
    } else if (!shown) {
      return;
    }
  }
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
        detail: `Fin-alysis limits how often one connection can ask for data, and no source was asked this time. This page asks again by itself in ${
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
