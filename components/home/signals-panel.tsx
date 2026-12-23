import type { StockPrice } from "@/types";
import {
  calculateSignalsScore,
  isToneReported,
  movesAreCurrent,
  readMarketSignals,
} from "@/lib/metrics";
import { formatExchangeDate, formatSignedPercent } from "@/lib/format";
import { buildRangeRuler } from "@/lib/range-ruler";
import { MetricExplanation } from "@/components/ui/metric-explanation";
import { moveDirection } from "./navigation";
import { SIGNALS_STYLE } from "./score-style";
import { describeSignals, type NewsSummary } from "./signals-display";

const TONE_CLASS = { up: "text-accent-ink", down: "text-caution-ink", flat: "text-ink" };

function Row({
  label,
  value,
  status,
  move,
}: {
  label: string;
  value: string;
  /** A word about the data, set quieter than a figure so a gap never reads as a result. */
  status?: boolean;
  move?: number | null;
}) {
  const direction = moveDirection(move ?? null);
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-base">
      <dt className="text-ink-soft">{label}</dt>
      <dd
        className={`text-right ${
          status
            ? "text-ink-quiet"
            : `font-semibold tabular-nums ${direction ? TONE_CLASS[direction] : ""}`
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * How the price and the headlines have been behaving.
 *
 * Lists all four things the reading is built from. The 52-week position counts
 * double and used to be missing from this list altogether.
 */
export function SignalsPanel({
  price,
  news,
  loading,
  newsLoading,
  unknownSymbol,
}: {
  price: StockPrice | null;
  news: NewsSummary | null;
  loading: boolean;
  /** The price is shown while the headlines are still on their way. */
  newsLoading: boolean;
  unknownSymbol: boolean;
}) {
  const change = readMarketSignals(price).dailyChangePercent;
  const recent = price?.recentChangePercent ?? null;
  const range = price ? buildRangeRuler(price.fiftyTwoWeekLow, price.fiftyTwoWeekHigh, price.price) : null;
  // A fallback price from before the latest session: its move is shown in the
  // sentence below with its own date, never in the row as today's (#22).
  const current = movesAreCurrent(price);
  const recordedOn = formatExchangeDate(price?.quotedAt ?? price?.fetchedAt);
  const display = describeSignals({ news, loading: newsLoading, unknownSymbol, priceRetrieved: price !== null });
  const reading = calculateSignalsScore(
    price,
    news?.state === "ok" ? news.tone : null,
    isToneReported(news)
  );
  const style = reading.state ? SIGNALS_STYLE[reading.state] : null;

  const missing = unknownSymbol ? "Not requested" : current ? "Not reported" : "Not current";
  const moveRow = (value: number | null) =>
    current && value !== null && !unknownSymbol
      ? { value: formatSignedPercent(value), move: value }
      : { value: missing, status: true };

  return (
    <div>
      <h3 className="flex items-center text-lg font-semibold">
        Recent signals
        <MetricExplanation metric="recentSignals" />
      </h3>
      <p className="mt-1 text-sm text-ink-quiet">
        How the shares have been trading, not how good the company is
      </p>

      {loading ? (
        <p className="mt-4 text-base text-ink-quiet" role="status">
          Loading…
        </p>
      ) : (
        <>
          {newsLoading ? (
            // The tone is a quarter of the reading, so a number now would change.
            <p className="mt-4 text-base text-ink-quiet" role="status">
              Waiting for the headlines…
            </p>
          ) : reading.score === null || !style ? (
            <>
              <p className="mt-4 text-lg font-semibold text-ink-quiet">Not scored</p>
              <p className="mt-1 text-base text-ink-soft">{display.notScoredReason}</p>
            </>
          ) : (
            <>
              <p className="mt-4 flex items-baseline gap-2.5">
                <span className={`type-reading tabular-nums ${style.text}`}>{reading.score}</span>
                <span className={`text-base font-semibold ${style.text}`}>{style.label}</span>
              </p>
              <p className="mt-1 text-sm text-ink-quiet">
                {reading.available < 4 ? `Built from ${reading.available} of 4 readings. ` : ""}
                {range ? "The 52-week position counts double." : ""}
              </p>
            </>
          )}

          <dl className="mt-4 divide-y divide-line border-y border-line">
            <Row
              label="52-week position"
              value={
                range ? `${Math.round(range.priceAt)}%` : unknownSymbol ? "Not requested" : "Not reported"
              }
              status={!range}
            />
            <Row label="Last few sessions" {...moveRow(recent)} />
            <Row label="Latest session" {...moveRow(change)} />
            <Row label="News tone" value={display.tone.text} status={display.tone.status} />
          </dl>

          {!current ? (
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">
              The moves{recordedOn ? ` from ${recordedOn}` : ""}
              {change !== null ? ` (${formatSignedPercent(change)} that session)` : ""} predate the
              latest session, so this reading leaves them out.
            </p>
          ) : null}
          {display.newsNote ? (
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">{display.newsNote}</p>
          ) : null}
        </>
      )}
    </div>
  );
}
