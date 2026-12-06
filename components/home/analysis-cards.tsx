"use client";

import type { StockMetrics } from "@/lib/metrics";
import {
  calculateSignalsScore,
  hasNegativeEquity,
  isLossMaking,
  isToneReported,
  movesAreCurrent,
  readMarketSignals,
} from "@/lib/metrics";
import type { StockFundamentals, StockPrice } from "@/types";
import { formatExchangeDate, formatMultiple, formatPercent, formatRupees, formatSignedPercent } from "@/lib/format";
import { MetricExplanation, ScoreExplanation } from "@/components/ui/metric-explanation";
import { styleFor } from "./score-style";
import { decideFigureCards } from "./figure-card-state";
import { describeSignals } from "./signals-display";
import type { NewsSummary } from "./signals-display";
import type { EducationKey } from "@/lib/education";

function Card({
  title,
  subtitle,
  topRule,
  style,
  state,
  children,
}: {
  title: string;
  subtitle: string;
  topRule?: string;
  /** Verdict style for a screening score. */
  style?: ReturnType<typeof styleFor>;
  /** Directional style for the market-position reading. */
  state?: { label: string; text: string };
  children: React.ReactNode;
}) {
  return (
    <section className={`border-t-4 bg-white p-5 shadow-sm ${topRule ?? "border-t-stone-200"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-medium text-stone-600">{title}</h3>
          <p className="mt-1 text-xs text-stone-500">{subtitle}</p>
        </div>
        {style ? (
          <span className={`shrink-0 whitespace-nowrap text-xs font-semibold ${style.text}`}>{style.label}</span>
        ) : state ? (
          <span className={`shrink-0 whitespace-nowrap text-xs font-semibold ${state.text}`}>{state.label}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function MetricRow({
  label,
  value,
  explain,
  tone,
  lines,
  status,
}: {
  label: string;
  value: string;
  /**
   * The value is a word about the data ("Not retrieved"), not a figure. It is
   * set quieter than a figure so a gap never reads as a result.
   */
  status?: boolean;
  explain?: EducationKey;
  tone?: "up" | "down" | "flat";
  /** Company-specific lines for this row's own explanation. */
  lines?: string[];
}) {
  const toneClass =
    tone === "up" ? "text-accent-ink" : tone === "down" ? "text-caution-ink" : "text-stone-800";

  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <dt className="flex min-w-0 items-center text-stone-600">
        {label}
        {explain ? <MetricExplanation metric={explain} lines={lines} /> : null}
      </dt>
      <dd
        className={`shrink-0 whitespace-nowrap text-right ${
          status ? "text-stone-500" : `font-medium tabular-nums ${tone ? toneClass : "text-stone-800"}`
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * The shared body of a card that carries a 0-100 reading.
 *
 * All three cards use this, so the number, the bar, the explanation trigger
 * and the coverage line sit in the same place in each. What differs is the
 * label vocabulary and the rule colour, which is the whole point of the third
 * card: it is a position, not a verdict.
 */
function ReadingBody({
  score,
  explain,
  style,
  lines,
  note,
  missing,
  emptyReason,
}: {
  score: number | null;
  explain: EducationKey;
  style: { text: string; bar: string };
  lines: string[];
  /** Shown under the bar in place of a coverage sentence. */
  note?: string;
  missing: string[];
  /** Why there is no score, when the card knows better than `missing` can say. */
  emptyReason?: string;
}) {
  if (score === null) {
    return (
      <div className="mt-4">
        <p className="text-lg font-semibold text-stone-600">Not scored</p>
        <p className="mt-1 text-xs leading-relaxed text-stone-600">
          {emptyReason ??
            (missing.length > 0
            ? `None of the figures this needs were published: ${missing.join(", ")}.`
            : "Nothing needed to build this was available.")}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="mt-4 flex items-baseline gap-1.5">
        <span className={`text-2xl font-semibold tabular-nums ${style.text}`}>{score}</span>
        <span className="text-sm font-medium text-stone-500">/100</span>
        <ScoreExplanation metric={explain} lines={lines} />
      </div>

      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-stone-100"
        role="presentation"
        aria-hidden="true"
      >
        <div
          className={`h-1.5 rounded-full transition-all ${style.bar}`}
          style={{ width: `${score}%` }}
        />
      </div>

      {note ? <p className="mt-2 text-xs text-stone-500">{note}</p> : null}
    </>
  );
}

function RecentSignalsCard({
  price,
  news,
  loading,
  unknownSymbol,
}: {
  price: StockPrice | null;
  news: NewsSummary | null;
  loading: boolean;
  unknownSymbol: boolean;
}) {
  const signals = readMarketSignals(price);
  const change = signals.dailyChangePercent;
  const direction = change === null ? null : change > 0 ? "up" : change < 0 ? "down" : "flat";
  // A fallback price from before the latest session: its move is shown in the
  // sentence below with its own date, never in the row as today's (#22).
  const movesCurrent = movesAreCurrent(price);
  // The header already says the price is not live and gives its date; this
  // says only what that means for the reading.
  const recordedOn = formatExchangeDate(price?.quotedAt ?? price?.fetchedAt);
  const priceNote = movesCurrent
    ? null
    : `The moves${recordedOn ? ` from ${recordedOn}` : ""}${
        change !== null ? ` (${formatSignedPercent(change)} that session)` : ""
      } predate the latest session, so this reading leaves them out.`;
  const display = describeSignals({ news, loading, unknownSymbol, priceRetrieved: price !== null });

  const toneReported = isToneReported(news);
  const reading = calculateSignalsScore(
    price,
    news?.state === "ok" ? news.tone : null,
    toneReported
  );

  // Same shape as the two screening cards: the rule, the label, the score and
  // the bar all move together. The reading differs in its vocabulary, which
  // describes how price and coverage have behaved rather than passing a
  // judgement on the company, and in its construction.
  const signalStyle =
    reading.state === "buoyant"
      ? { text: "text-accent-ink", bar: "bg-accent", rule: "border-t-accent" }
      : reading.state === "soft"
        ? { text: "text-caution-ink", bar: "bg-caution", rule: "border-t-caution" }
        : { text: "text-stone-700", bar: "bg-stone-500", rule: "border-t-stone-400" };

  // Behaviour, not location. A stock resting on its 52-week low while flat and
  // a one in freefall score alike, so the label cannot claim either is falling
  // or is near its low. The popover carries where the price actually sits.
  const signalLabel =
    reading.state === "buoyant" ? "Buoyant" : reading.state === "soft" ? "Soft" : "Steady";

  return (
    <Card
      title="Recent signals"
      subtitle="Price position, news coverage and sentiment"
      topRule={signalStyle.rule}
      state={reading.state ? { label: signalLabel, text: signalStyle.text } : undefined}
    >
      {loading ? (
        <p className="mt-4 text-sm text-stone-500" role="status">
          Loading…
        </p>
      ) : (
        <>
          <ReadingBody
            score={reading.score}
            explain="recentSignals"
            style={signalStyle}
            missing={[]}
            emptyReason={display.notScoredReason}
            note={`Built from ${reading.available} of 4 inputs.`}
            // The explanation above these lines already says this is not a
            // quality measure; repeating it here said it twice in one popover.
            lines={reading.notes}
          />

          <dl className="mt-5 space-y-2.5 border-t border-stone-100 pt-4">
            <MetricRow
              label="Session"
              explain="freshness"
              value={
                unknownSymbol
                  ? "Not requested"
                  : !movesCurrent
                    ? "Not current"
                    : change === null
                      ? "Not reported"
                      : formatSignedPercent(change)
              }
              status={unknownSymbol || !movesCurrent || change === null}
              tone={direction ?? "flat"}
            />
            {/*
              No "?" on the two news rows: it opened the same Recent signals
              explanation as the "?" beside the score, three times in one card.
            */}
            <MetricRow
              label="News tone"
              value={display.tone.text}
              status={display.tone.status}
            />
            <MetricRow
              label="Articles found"
              value={display.articles.text}
              status={display.articles.status}
            />
          </dl>

          {priceNote ? (
            <p className="mt-3 text-xs leading-relaxed text-stone-600">{priceNote}</p>
          ) : null}
          {display.newsNote ? (
            <p className="mt-3 text-xs leading-relaxed text-stone-600">{display.newsNote}</p>
          ) : null}
        </>
      )}
    </Card>
  );
}

export function AnalysisCards({
  fundamentals,
  metrics,
  price,
  news,
  loading,
  unknownSymbol,
}: {
  fundamentals: StockFundamentals | null;
  metrics: StockMetrics | null;
  price: StockPrice | null;
  news: NewsSummary | null;
  loading: boolean;
  unknownSymbol: boolean;
}) {
  const decision = decideFigureCards({
    loading,
    fundamentalsPresent: Boolean(fundamentals),
    unknownSymbol,
    businessQuality: metrics?.businessQuality,
    valuation: metrics?.valuation,
  });

  const qualityStyle = styleFor(decision.businessQuality?.verdict ?? "unknown");
  const valuationStyle = styleFor(decision.valuation?.verdict ?? "unknown");

  /**
   * A dash, for both "still loading" and "nothing to show". The reason, when
   * there is one, is stated once above the grid by the decision above.
   */
  const quietPlaceholder = (
    <p className="mt-4 text-lg font-semibold text-stone-400" aria-hidden="true">
      —
    </p>
  );

  return (
    <div className="mb-12">
      {decision.notice ? (
        <p className="mb-4 text-sm leading-relaxed text-stone-600">{decision.notice}</p>
      ) : null}

      <div className="grid gap-6 sm:grid-cols-3">
        <Card
          title="Business quality"
          subtitle="Returns on equity, dividend yield and capital"
          topRule={decision.businessQuality ? qualityStyle.topRule : undefined}
          // "Not scored" is said once, in the body. In the header it repeated the
          // body and, being two words in a narrow corner, wrapped.
          style={decision.businessQuality?.score != null ? qualityStyle : undefined}
        >
          {decision.businessQuality ? (
            <>
              <ReadingBody
                score={decision.businessQuality.score}
                explain="businessQuality"
                style={qualityStyle}
                missing={decision.businessQuality.missing}
                note={`Built from ${decision.businessQuality.available} of ${decision.businessQuality.considered} figure${decision.businessQuality.considered === 1 ? "" : "s"}.`}
                lines={[
                  ...decision.businessQuality.highlights,
                  ...(decision.businessQuality.missing.length > 0
                    ? [
                        `Not published: ${decision.businessQuality.missing.join(", ")}. These contributed nothing to the score.`,
                      ]
                    : []),
                ]}
              />
              <dl className="mt-5 space-y-2.5 border-t border-stone-100 pt-4">
                {/* Blank for a reason the score reads (#28): say the reason, not "—". */}
                <MetricRow
                  label="ROE"
                  explain="roe"
                  value={fundamentals && hasNegativeEquity(fundamentals) ? "Negative equity" : formatPercent(fundamentals?.roe)}
                  status={fundamentals ? hasNegativeEquity(fundamentals) : false}
                />
                <MetricRow label="ROCE" explain="roce" value={formatPercent(fundamentals?.roce)} />
                <MetricRow
                  label="Dividend"
                  explain="dividendYield"
                  value={formatPercent(fundamentals?.dividendYield)}
                />
              </dl>
            </>
          ) : (
            quietPlaceholder
          )}
        </Card>

        <Card
          title="Valuation"
          subtitle="Price against earnings and net worth"
          topRule={decision.valuation ? valuationStyle.topRule : undefined}
          style={decision.valuation?.score != null ? valuationStyle : undefined}
        >
          {decision.valuation ? (
            <>
              <ReadingBody
                score={decision.valuation.score}
                explain="valuation"
                style={valuationStyle}
                missing={decision.valuation.missing}
                note={`Built from ${decision.valuation.available} of ${decision.valuation.considered} figure${decision.valuation.considered === 1 ? "" : "s"}.`}
                lines={[
                  ...decision.valuation.highlights,
                  ...(decision.valuation.missing.length > 0
                    ? [
                        `Not published: ${decision.valuation.missing.join(", ")}. These contributed nothing to the score.`,
                      ]
                    : []),
                ]}
              />
              <dl className="mt-5 space-y-2.5 border-t border-stone-100 pt-4">
                <MetricRow
                  label="P/E"
                  explain="peRatio"
                  value={
                    fundamentals?.peRatio == null && fundamentals && isLossMaking(fundamentals)
                      ? "Loss-making"
                      : formatMultiple(fundamentals?.peRatio)
                  }
                  status={fundamentals?.peRatio == null && fundamentals ? isLossMaking(fundamentals) : false}
                />
                <MetricRow
                  label="P/B"
                  explain="pbRatio"
                  value={
                    fundamentals?.pbRatio == null && fundamentals && hasNegativeEquity(fundamentals)
                      ? "Negative equity"
                      : formatMultiple(fundamentals?.pbRatio)
                  }
                  status={fundamentals?.pbRatio == null && fundamentals ? hasNegativeEquity(fundamentals) : false}
                />
                <MetricRow
                  label="Book value"
                  explain="bookValue"
                  value={formatRupees(fundamentals?.bookValue)}
                />
              </dl>
            </>
          ) : (
            quietPlaceholder
          )}
        </Card>

        <RecentSignalsCard
          price={price}
          news={news}
          loading={loading}
          unknownSymbol={unknownSymbol}
        />
      </div>
    </div>
  );
}
