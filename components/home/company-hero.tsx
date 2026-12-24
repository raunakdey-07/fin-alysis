import type { Provenance, StockFundamentals, StockPrice } from "@/types";
import { formatRupees, formatSignedPercent } from "@/lib/format";
import { DataStatus } from "./data-status";
import { moveDirection } from "./navigation";
import { RangeScale } from "./range-scale";

const MOVE_CLASS = { up: "text-field-up", down: "text-field-down", flat: "text-field-quiet" };

/** Who the company is, what a share costs, and where that sits in its year. */
export function CompanyHero({
  symbol,
  ticker,
  companyName,
  price,
  fundamentals,
  quoteProvenance,
  fundamentalsProvenance,
  warnings,
  loading,
  unknownSymbol,
}: {
  symbol: string;
  ticker: string;
  companyName: string;
  price: StockPrice | null;
  fundamentals: StockFundamentals | null;
  quoteProvenance: Provenance | null;
  fundamentalsProvenance: Provenance | null;
  warnings: string[];
  loading: boolean;
  unknownSymbol: boolean;
}) {
  // The industry names the sector more closely, so the sector is only a stand-in.
  const place = fundamentals?.industry ?? fundamentals?.sector ?? "";
  // The price can be here before the rest of the company.
  const waiting = loading && price === null;

  return (
    <section aria-labelledby="company-heading" className="pb-6 pt-10 sm:pt-16">
      {/* Side by side on a wide screen only, so the price does not jump to a new
          line when a ticker is replaced by a longer name. */}
      <div className="flex flex-col gap-x-12 gap-y-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-3xl">
          <h1 id="company-heading" className="type-company text-balance wrap-break-word">
            {companyName}
          </h1>
          <p className="mt-3 min-h-6 text-base text-field-quiet">{place}</p>
        </div>

        <div className="min-h-[5.5rem] lg:shrink-0">
          {waiting ? (
            <p className="text-base text-field-quiet" role="status">
              Loading figures…
            </p>
          ) : price ? (
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="type-reading tabular-nums">{formatRupees(price.price)}</span>
              {price.changePercent !== null ? (
                <span
                  className={`text-lg font-semibold tabular-nums ${
                    MOVE_CLASS[moveDirection(price.changePercent) ?? "flat"]
                  }`}
                >
                  {formatSignedPercent(price.changePercent)}
                </span>
              ) : (
                <span className="text-sm text-field-quiet">Session change not reported</span>
              )}
            </p>
          ) : (
            <p className="max-w-sm text-base">
              {unknownSymbol
                ? `${ticker} is not one of the tickers Fin-alysis covers.`
                : `No price could be retrieved for ${ticker}.`}
            </p>
          )}

          {!waiting ? (
            <DataStatus
              price={price}
              fundamentals={fundamentals}
              quoteProvenance={quoteProvenance}
              fundamentalsProvenance={fundamentalsProvenance}
              warnings={warnings}
              unknownSymbol={unknownSymbol}
              loading={loading}
            />
          ) : null}
        </div>
      </div>

      {price ? (
        <RangeScale symbol={symbol} price={price} />
      ) : waiting ? (
        <div className="mt-10 h-[9.5rem] sm:mt-14" aria-hidden="true" />
      ) : null}
    </section>
  );
}
