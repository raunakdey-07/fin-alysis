import type { MetricsPayload } from "@/app/api/metrics/route";
import type { NewsPayload } from "@/app/api/news/route";

/** A source that failed this time does not take what it said last time off the page. */
export function keepFigures(next: MetricsPayload, last: MetricsPayload): MetricsPayload {
  const filled = { ...next };
  if (!next.fundamentals && last.fundamentals) {
    filled.fundamentals = last.fundamentals;
    filled.metrics = last.metrics;
    filled.verdict = last.verdict;
  }
  if (!next.quote && last.quote) {
    const { quote } = last;
    const ageMs = Math.max(0, Date.now() - Date.parse(quote.fetchedAt));
    filled.quote = { ...quote, freshness: { kind: "stale-cache", ageMs } };
  }
  return filled;
}

/** The news source did not answer, which is not the same as there being no news. */
export const newsFailed = (news: NewsPayload): boolean => news.state === "unavailable";

/** Headlines already on the page outlast an answer without any. */
export const keepHeadlines = (next: NewsPayload, last: NewsPayload): NewsPayload =>
  newsFailed(next) && last.state === "ok" ? { ...last, beingReplaced: false } : next;
