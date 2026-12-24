import type { StockFundamentals } from "@/types";
import type { ScreeningVerdict, StockMetrics } from "@/lib/metrics";
import { reachableRange } from "@/lib/metrics/scales";
import { ScoreRule } from "./score-rule";
import { styleFor } from "./score-style";
import { buildChecks } from "./verdict-checks";

const GROUND = {
  above: "bg-accent-wash",
  middle: "bg-sunk",
  below: "bg-caution-wash",
  "insufficient-data": "bg-sunk",
} as const;

/**
 * What the screen found.
 *
 * The reading and its two scores take a band of their own, in the colour of the
 * reading. They used to be a heading on the same ground as everything else,
 * with the scores in a grey caption under it, and were easy to scroll past.
 *
 * The reasons are the scales directly below, so they are not listed here too.
 */
export function VerdictSection({
  ticker,
  verdict,
  metrics,
  fundamentals,
  loading,
  failure,
}: {
  ticker: string;
  verdict: ScreeningVerdict | null;
  metrics: StockMetrics | null;
  fundamentals: StockFundamentals | null;
  loading: boolean;
  /** Set when neither the price nor the figures came back. */
  failure: { title: string; detail: string } | null;
}) {
  if (loading) {
    return (
      // About as tall as the readings are, so the sections below hardly move.
      <section aria-label="Screening readings" className="min-h-144 bg-sunk py-12 sm:py-16 lg:min-h-105">
        <p className="mx-auto w-full max-w-6xl px-5 text-base text-ink-quiet sm:px-8" role="status">
          Working out the screening picture…
        </p>
      </section>
    );
  }

  if (failure || !verdict || !metrics || !fundamentals) {
    return (
      <section aria-labelledby="verdict-heading" className="bg-sunk py-12 sm:py-16">
        <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
          <h2
            id="verdict-heading"
            className={`type-verdict max-w-3xl text-balance ${failure ? "text-caution-ink" : ""}`}
          >
            {failure?.title ?? `No scores for ${ticker}`}
          </h2>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-soft">
            {failure?.detail ??
              "The price source answered but the company-figures source did not, so there is nothing to screen. This says nothing about the company itself."}
          </p>
        </div>
      </section>
    );
  }

  const style = styleFor(verdict.label === "insufficient-data" ? "unknown" : verdict.label);
  const checks = buildChecks(fundamentals, verdict);
  const { businessQuality, valuation, sectorProfile } = metrics;

  return (
    <section aria-labelledby="verdict-heading" className={GROUND[verdict.label]}>
      <div className="mx-auto grid w-full max-w-6xl items-center gap-x-16 gap-y-10 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div>
          <h2 id="verdict-heading" className={`type-verdict text-balance ${style.text}`}>
            {verdict.headline}
          </h2>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-soft">
            {verdict.summary} 50 is the middle. This is arithmetic on published figures, not an opinion on the shares.
          </p>
          {checks.length > 0 ? (
            <>
              <h3 className="mt-6 text-lg font-semibold">Worth checking</h3>
              <ul className="mt-1 max-w-xl space-y-2 text-base leading-relaxed text-ink-soft">
                {checks.map((check) => (
                  <li key={check}>{check}</li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
        <div className="space-y-9">
          <ScoreRule
            title="Business quality"
            score={businessQuality}
            range={reachableRange("businessQuality", sectorProfile)}
          />
          <ScoreRule
            title="Valuation"
            score={valuation}
            range={reachableRange("valuation", sectorProfile)}
            note="A lower P/E and P/B score higher"
          />
        </div>
      </div>
    </section>
  );
}
