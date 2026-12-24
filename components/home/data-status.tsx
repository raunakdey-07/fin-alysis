"use client";

import type { FreshnessTone } from "@/lib/format";
import type { Provenance, StockFundamentals, StockPrice } from "@/types";
import { describePriceFreshness, formatExchangeDate } from "@/lib/format";
import { ExplanationPopover } from "@/components/ui/metric-explanation";
import { describeDataSources } from "./data-status-lines";

const FRESHNESS_TONE_CLASS: Record<FreshnessTone, string> = {
  live: "text-field-quiet",
  recent: "text-field-quiet",
  stale: "text-field-down",
  unknown: "text-field-quiet",
};

/**
 * How current the page is, and where every figure came from.
 *
 * Only when the price was recorded is said out loud, because a reader needs it
 * before trusting a number. Where each came from is behind the "?".
 *
 * Failures are the exception. A degraded source is stated in the open, because
 * a warning nobody reads is not a warning.
 */
export function DataStatus({
  price,
  fundamentals,
  quoteProvenance,
  fundamentalsProvenance,
  warnings,
  unknownSymbol,
  loading,
}: {
  price: StockPrice | null;
  fundamentals: StockFundamentals | null;
  quoteProvenance: Provenance | null;
  fundamentalsProvenance: Provenance | null;
  warnings: string[];
  unknownSymbol: boolean;
  /** The company figures are still on their way. */
  loading: boolean;
}) {
  const freshness = price
    ? describePriceFreshness({
        quotedAt: price.quotedAt,
        fetchedAt: price.fetchedAt,
        freshness: price.freshness,
      })
    : null;

  const figuresDate = formatExchangeDate(fundamentals?.periodEnd ?? null);
  const fetchedOn = formatExchangeDate(fundamentals?.fetchedAt ?? null);
  const degraded =
    !unknownSymbol &&
    (freshness?.tone === "stale" || warnings.length > 0 || price === null);

  const lines = describeDataSources({
    unknownSymbol,
    priceSource: quoteProvenance?.source,
    priceDetail: freshness?.detail ?? null,
    figuresSource: fundamentalsProvenance?.source,
    basis: fundamentals?.basis,
    figuresDate,
    fetchedOn,
    loading,
  });

  return (
    <div className="mt-2">
      <p className={`flex items-center text-sm ${degraded ? "text-field-down" : FRESHNESS_TONE_CLASS[freshness?.tone ?? "unknown"]}`}>
        {/*
          Without a price, the line above already says so ("No price could be
          retrieved…", or that the ticker is not covered). Repeating it here read
          as a second warning, so the trigger names what it opens instead.
        */}
        {freshness?.label ?? "Data sources"}
        <ExplanationPopover
          onField
          localKey="sources"
          label="Where these figures come from"
          title="Data sources"
          body={lines.map((line) => (
            <span key={line} className="mt-2 block first:mt-0">
              {line}
            </span>
          ))}
        />
      </p>

      {warnings.length > 0 ? (
        <ul className="mt-1 space-y-0.5">
          {warnings.map((warning) => (
            <li key={warning} className="max-w-md text-sm leading-relaxed text-field-down">
              {warning}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
