"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import type { StockFundamentals } from "@/types";
import {
  BASE_SCORE,
  calculateMetrics,
  describeVerdict,
  hasNegativeEquity,
  isLossMaking,
  type MetricScore,
} from "@/lib/metrics";
import {
  figureScales,
  type FigureScale,
  type ScaleKey,
  type ScoreGroup,
} from "@/lib/metrics/scales";
import { formatRupees } from "@/lib/format";
import { decideFigureCards } from "./figure-card-state";
import { figureName, FigureRow, formatFigure } from "./figure-row";
import { formatPoints, styleFor } from "./score-style";

type Trial = Partial<Record<ScaleKey, number>>;

const GROUPS: { group: ScoreGroup; title: string; asks: string }[] = [
  {
    group: "businessQuality",
    title: "Business quality",
    asks: "What the company earns on the money in it",
  },
  {
    group: "valuation",
    title: "Valuation",
    asks: "What the share price asks for those earnings. Lower is scored higher",
  },
];

/** Why a figure is blank, when the blank is itself a finding (#28). */
function blankReason(key: ScaleKey, fundamentals: StockFundamentals): string | null {
  if (key === "peRatio" && isLossMaking(fundamentals)) return "Loss-making";
  if ((key === "pbRatio" || key === "roe") && hasNegativeEquity(fundamentals))
    return "Negative equity";
  return null;
}

/** ROE on negative equity is a loss over a negative number, so it is not a figure. */
function publishedValue(key: ScaleKey, fundamentals: StockFundamentals): number | null {
  if (key === "roe" && hasNegativeEquity(fundamentals)) return null;
  return fundamentals[key];
}

/** "50 to start, +18 ROE, +10 ROCE, +4 dividend yield." */
function sumInWords(score: MetricScore): string {
  return `${[
    `${BASE_SCORE} to start`,
    ...score.contributions.map(
      (entry) =>
        `${formatPoints(entry.delta)} ${entry.label === "Dividend yield" ? "dividend yield" : entry.label}`,
    ),
  ].join(", ")}.`;
}

function ScoreSummary({
  title,
  asks,
  score,
}: {
  title: string;
  asks: string;
  score: MetricScore;
}) {
  const style = styleFor(score.verdict);

  return (
    <div>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-ink-quiet">{asks}</p>

      {score.score === null ? (
        <>
          <p className="mt-4 text-lg font-semibold text-ink-quiet">Not scored</p>
          <p className="mt-1 text-base text-ink-soft">
            None of the figures this needs were published: {score.missing.join(", ")}.
          </p>
        </>
      ) : (
        <>
          <p className="mt-4 flex items-baseline gap-2.5">
            <span className={`type-reading tabular-nums ${style.text}`}>{score.score}</span>
            <span className={`text-base font-semibold ${style.text}`}>{style.label}</span>
          </p>
          <p className="mt-2 text-base text-ink-soft">{sumInWords(score)}</p>
        </>
      )}
    </div>
  );
}

/**
 * The figures, each on its sector's own scale, and the sum that makes a score.
 *
 * Moving a hairline asks "what if". The scores recalculate through the same
 * functions the server uses. A tried value is never shown as a published one:
 * it is underlined, the published figure stays marked, and a bar says so until
 * it is put back.
 */
export function FigureScales({
  symbol,
  fundamentals,
  loading,
  unknownSymbol,
}: {
  symbol: string;
  fundamentals: StockFundamentals | null;
  loading: boolean;
  unknownSymbol: boolean;
}) {
  const [trial, setTrial] = useState<Trial>({});
  // The same function the API ran on the same figures, so this is the API's
  // answer with the arithmetic attached.
  const metrics = fundamentals ? calculateMetrics(fundamentals) : null;

  const decision = decideFigureCards({
    loading,
    fundamentalsPresent: Boolean(fundamentals),
    unknownSymbol,
    businessQuality: metrics?.businessQuality,
    valuation: metrics?.valuation,
  });

  if (!fundamentals || !metrics) {
    return (
      <p className="mt-4 text-base text-ink-soft" role={loading ? "status" : undefined}>
        {loading ? "Loading the figures…" : decision.notice}
      </p>
    );
  }

  const changed = Object.keys(trial) as ScaleKey[];
  const trying = changed.length > 0;
  const shown = trying ? calculateMetrics({ ...fundamentals, ...trial }) : metrics;
  const scales = figureScales(metrics.sectorProfile);

  function tryValue(scale: FigureScale, value: number) {
    const published = publishedValue(scale.key, fundamentals!);
    setTrial((current) => {
      const next = { ...current };
      // Landing back on the published figure is the same as not having moved it.
      if (published !== null && Math.abs(published - value) < scale.step / 2)
        delete next[scale.key];
      else next[scale.key] = value;
      return next;
    });
  }

  return (
    <>
      {GROUPS.map(({ group, title, asks }) => (
        <div
          key={group}
          className="grid gap-x-12 gap-y-4 border-t border-line py-8 first:border-t-0 md:grid-cols-[15rem_minmax(0,1fr)]"
        >
          <ScoreSummary title={title} asks={asks} score={shown[group]} />
          <div className="min-w-0 md:-my-4">
            {scales
              .filter((scale) => scale.group === group)
              .map((scale) => (
                <FigureRow
                  key={scale.key}
                  symbol={symbol}
                  scale={scale}
                  profile={metrics.sectorProfile}
                  published={publishedValue(scale.key, fundamentals)}
                  trial={trial[scale.key] ?? null}
                  blank={blankReason(scale.key, fundamentals)}
                  points={
                    shown[group].contributions.find((entry) => entry.label === scale.label)
                      ?.delta ?? null
                  }
                  onTry={(value) => tryValue(scale, value)}
                />
              ))}
            {group === "valuation" ? (
              <p className="py-2 text-base text-ink-soft">
                Book value, the B in P/B, is {formatRupees(fundamentals.bookValue)} a share.
              </p>
            ) : null}
          </div>
        </div>
      ))}

      {trying ? (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between md:flex-nowrap gap-x-6 gap-y-3 rounded-xl bg-ink px-5 py-4 text-page shadow-xl">
          <p className="text-base">
            <span className="font-semibold">
              What if{" "}
              {changed
                .map((key) => `${figureName(key)} were ${formatFigure(key, trial[key] ?? null)}`)
                .join(" and ")}
              ?
            </span>{" "}
            {describeVerdict(shown).headline}, with business quality{" "}
            {shown.businessQuality.score ?? "not scored"} and valuation{" "}
            {shown.valuation.score ?? "not scored"}. These are not published figures.
          </p>
          <button
            type="button"
            onClick={() => setTrial({})}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-lg border border-current px-4 text-base font-semibold outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-page"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Put the published figures back
          </button>
        </div>
      ) : null}
    </>
  );
}
