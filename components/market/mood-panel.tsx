import type { NewsPayload } from "@/app/api/news/route";
import { breadthOf, moodOf, type MarketPayload } from "@/lib/market/summary";
import { MetricExplanation } from "@/components/ui/metric-explanation";
import { SIGNALS_STYLE } from "@/components/home/score-style";

/** What the retrieved headlines add up to, in one sentence that can be checked. */
function describeHeadlines(news: NewsPayload | null): string {
  if (!news || news.state !== "ok") return "No market headlines were retrieved.";
  const { tone, articleCount, directionalCount, thin } = news.tone;
  const read = `${directionalCount} of ${articleCount} carry a direction`;
  if (tone === "unknown" || thin) return `Too few headlines to call a tone: ${read}.`;
  if (tone === "neutral") return `Headlines point both ways: ${read}.`;
  return `Headlines read ${tone} on balance: ${read}.`;
}

/**
 * The mood of the market: how many companies rose, and how the news reads.
 *
 * The word comes from the companies alone. Headlines mostly report the move
 * that has already been counted, so they are shown beside it, not added to it.
 */
export function MoodPanel({
  market,
  news,
  loading,
  newsLoading,
}: {
  market: MarketPayload | null;
  news: NewsPayload | null;
  loading: boolean;
  newsLoading: boolean;
}) {
  const breadth = breadthOf(market?.movers ?? []);
  const mood = moodOf(breadth);
  const style = mood ? SIGNALS_STYLE[mood] : null;
  const open = market?.session === "open";

  return (
    <div>
      <h3 className="flex items-center text-lg font-semibold">
        Market mood
        <MetricExplanation metric="marketMood" />
      </h3>

      {loading ? (
        <p className="mt-4 text-base text-ink-quiet" role="status">
          Loading…
        </p>
      ) : (
        <>
          {style ? (
            <>
              <p className={`type-reading mt-3 ${style.text}`}>{style.label}</p>
              <div className="mt-4 flex h-3 gap-0.5" aria-hidden="true">
                {(
                  [
                    [breadth.down, "bg-caution"],
                    [breadth.flat, "bg-line-strong"],
                    [breadth.up, "bg-accent"],
                  ] as const
                ).map(([count, fill]) =>
                  count > 0 ? (
                    <span
                      key={fill}
                      style={{ flexGrow: count }}
                      className={`first:rounded-l-full last:rounded-r-full ${fill}`}
                    />
                  ) : null,
                )}
              </div>
              <p className="mt-2 flex justify-between gap-4 text-base font-semibold tabular-nums">
                <span className="text-caution-ink">
                  {breadth.down} {open ? "down" : "fell"}
                </span>
                {breadth.flat > 0 ? (
                  <span className="font-normal text-ink-quiet">{breadth.flat} unchanged</span>
                ) : null}
                <span className="text-accent-ink">
                  {breadth.up} {open ? "up" : "rose"}
                </span>
              </p>
            </>
          ) : (
            <p className="mt-3 text-base text-ink-soft">
              Too few Nifty 50 companies answered to say how many rose or fell.
            </p>
          )}
          <p className="mt-4 text-base leading-relaxed text-ink-soft">
            {newsLoading ? "Reading the headlines…" : describeHeadlines(news)}
          </p>
        </>
      )}
    </div>
  );
}
