import type { StockPrice } from "@/types";
import { formatRupees } from "@/lib/format";
import { buildRangeRuler } from "@/lib/range-ruler";

/**
 * The 52-week range as a length of rule, running off both edges of the screen.
 *
 * The part between the year's low and high is bright; the rule beyond it is
 * faint, so the range reads as a stretch of something longer. The hairline is
 * the price.
 */
export function RangeScale({ symbol, price }: { symbol: string; price: StockPrice }) {
  const ruler = buildRangeRuler(price.fiftyTwoWeekLow, price.fiftyTwoWeekHigh, price.price);
  if (!ruler) return null;

  const labels = ruler.ticks.filter((tick) => tick.major && tick.within);
  const decimals = labels.some((tick) => !Number.isInteger(tick.value)) ? 1 : 0;

  return (
    <figure className="mt-10 sm:mt-14">
      <figcaption className="sr-only">
        52-week range: low {formatRupees(price.fiftyTwoWeekLow)}, high{" "}
        {formatRupees(price.fiftyTwoWeekHigh)}. The price sits {Math.round(ruler.priceAt)}% of the
        way up.
      </figcaption>

      <div aria-hidden="true">
        <div className="mb-3 flex items-end justify-between gap-4 text-sm text-field-quiet">
          <p>
            52-week low
            <span className="block text-base font-semibold tabular-nums text-field-ink">
              {formatRupees(price.fiftyTwoWeekLow)}
            </span>
          </p>
          <p className="text-right">
            52-week high
            <span className="block text-base font-semibold tabular-nums text-field-ink">
              {formatRupees(price.fiftyTwoWeekHigh)}
            </span>
          </p>
        </div>

        <div className="relative h-24">
          <svg className="absolute inset-0 h-full w-full overflow-visible">
            {/* A price is never zero or less, so the rule stops there. */}
            {ruler.ticks
              .filter((tick) => tick.value > 0)
              .map((tick) => (
                <line
                  key={tick.value}
                  x1={`${tick.at}%`}
                  x2={`${tick.at}%`}
                  y1="0"
                  y2={tick.major ? 48 : tick.half ? 32 : 20}
                  stroke={tick.within ? "var(--field-quiet)" : "var(--field-line)"}
                  strokeWidth={tick.major ? 2 : 1}
                />
              ))}
          </svg>

          {labels.map((tick, index) => (
            <span
              key={tick.value}
              style={{ left: `${tick.at}%` }}
              className={`absolute top-14 -translate-x-1/2 text-sm tabular-nums text-field-quiet ${
                index % 2 === 1 ? "max-sm:hidden" : ""
              }`}
            >
              {tick.value.toLocaleString("en-IN", {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals,
              })}
            </span>
          ))}

          <div
            key={symbol}
            style={{ left: `${ruler.priceAt}%` }}
            className="settle absolute -top-3 h-16 w-1 -translate-x-1/2 rounded-full bg-field-ink shadow-[0_0_0_4px_var(--field)]"
          />
        </div>
      </div>
    </figure>
  );
}
