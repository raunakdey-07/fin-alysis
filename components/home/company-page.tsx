"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Provenance } from "@/types";
import type { MetricsPayload } from "@/app/api/metrics/route";
import type { NewsPayload } from "@/app/api/news/route";
import { MetricExplanation } from "@/components/ui/metric-explanation";
import { CompanyHero } from "./company-hero";
import { FigureScales } from "./figure-scales";
import { companyDisplayName, documentTitle } from "./navigation";
import { NewsSection } from "./news-section";
import { describeLoadFailure, loadCompany } from "./page-load";
import { ResearchLinks } from "./research-links";
import { SignalsPanel } from "./signals-panel";
import type { NewsSummary } from "./signals-display";
import { VerdictSection } from "./verdict-section";

function summariseNews(news: NewsPayload | null): NewsSummary {
  return news
    ? {
        state: news.state,
        tone: news.tone.tone,
        articleCount: news.tone.articleCount,
        toneThin: news.tone.thin,
        directionalCount: news.tone.directionalCount,
      }
    : { state: "unavailable", tone: "unknown", articleCount: 0 };
}

/** One company: its price, its screening readings, its figures and its news. */
export function CompanyPage({ symbol }: { symbol: string }) {
  const [metrics, setMetrics] = useState<MetricsPayload | null>(null);
  const [news, setNews] = useState<NewsPayload | null>(null);
  const [newsProvenance, setNewsProvenance] = useState<Provenance | null>(null);
  /**
   * Kept even when the metrics call fails. The failure response carries the
   * reason each source could not answer, and that is exactly what the reader
   * needs when the page is empty.
   */
  const [metricsProvenance, setMetricsProvenance] = useState<Provenance | null>(null);
  const [metricsErrorCode, setMetricsErrorCode] = useState<string | null>(null);
  const [listedName, setListedName] = useState<string | null>(null);
  const [metricsRetryAfter, setMetricsRetryAfter] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const requestId = useRef(0);
  const ticker = symbol.replace(/\.NS$/i, "");

  const load = useCallback(async (apiSymbol: string, signal: AbortSignal) => {
    const result = await loadCompany<MetricsPayload, NewsPayload>(
      {
        metrics: `/api/metrics?symbol=${encodeURIComponent(apiSymbol)}`,
        news: `/api/news?symbol=${encodeURIComponent(apiSymbol)}&limit=8`,
      },
      { signal },
    );
    // Aborted: the reader has moved to another company.
    if (!result) return;

    setMetrics(result.metrics);
    setMetricsProvenance(result.metricsProvenance);
    setMetricsErrorCode(result.metricsErrorCode);
    setListedName(result.listedName);
    setMetricsRetryAfter(result.retryAfterSeconds);
    setNews(result.news);
    setNewsProvenance(result.newsProvenance);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const id = ++requestId.current;

    // Known exception, tracked for refactor in the set-state-in-effect issue.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the previous company before fetching
    setLoading(true);
    setMetrics(null);
    setNews(null);
    setNewsProvenance(null);
    setMetricsProvenance(null);
    setMetricsErrorCode(null);
    setListedName(null);
    setMetricsRetryAfter(null);

    load(ticker, controller.signal)
      .catch(() => undefined)
      .finally(() => {
        if (id === requestId.current && !controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [ticker, load]);

  const price = metrics?.quote ?? null;
  const fundamentals = metrics?.fundamentals ?? null;
  const companyName = companyDisplayName(fundamentals?.companyName, listedName, symbol);

  // The tab and any shared link name the company on screen (#58). Set again
  // when loading ends: Next streams the layout's metadata title in after the
  // first render, which overwrote a title set only on mount.
  useEffect(() => {
    document.title = documentTitle(companyName);
  }, [companyName, loading]);

  const warnings = [
    ...(metricsProvenance?.warnings ?? []),
    ...(metrics?.quoteProvenance?.warnings ?? []),
    ...(metrics?.fundamentalsProvenance?.warnings ?? []),
    ...(newsProvenance?.warnings ?? []),
  ];

  const nothingLoaded = !loading && !price && !fundamentals;
  /** A ticker the user mistyped is a different problem from a provider outage. */
  const unknownSymbol = metricsErrorCode === "UNKNOWN_SYMBOL";
  const bands = metrics?.metrics?.sectorProfile.label;

  return (
    <>
      <div className="overflow-x-clip bg-field text-field-ink">
        <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
          <CompanyHero
            symbol={symbol}
            ticker={ticker}
            companyName={companyName}
            price={price}
            fundamentals={fundamentals}
            quoteProvenance={metrics?.quoteProvenance ?? metricsProvenance}
            fundamentalsProvenance={metrics?.fundamentalsProvenance ?? metricsProvenance}
            warnings={Array.from(new Set(warnings))}
            loading={loading}
            unknownSymbol={unknownSymbol}
          />
        </div>
      </div>

      <VerdictSection
        ticker={ticker}
        verdict={metrics?.verdict ?? null}
        metrics={metrics?.metrics ?? null}
        fundamentals={fundamentals}
        loading={loading}
        failure={
          nothingLoaded ? describeLoadFailure(ticker, metricsErrorCode, metricsRetryAfter) : null
        }
      />

      <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        <section
          aria-labelledby="figures-heading"
          className="py-10 sm:py-14"
        >
          <div className="flex items-start">
            <h2 id="figures-heading" className="type-section">
              {bands ? `The figures on the ${bands} scale` : "The figures"}
            </h2>
            {fundamentals ? <MetricExplanation metric="scores" label="How the scores work" /> : null}
          </div>
          {fundamentals ? (
            <p className="mt-2 max-w-2xl text-base text-ink-soft">
              Drag a marker to see how another number would score.
            </p>
          ) : null}
          <div className="mt-4">
            <FigureScales
              key={symbol}
              symbol={symbol}
              fundamentals={fundamentals}
              loading={loading}
              unknownSymbol={unknownSymbol}
            />
          </div>
        </section>

        <section
          aria-labelledby="signals-heading"
          className="border-t border-line py-10 sm:py-14"
        >
          <h2 id="signals-heading" className="type-section">
            Price and news
          </h2>
          <div className="mt-8 grid gap-x-16 gap-y-10 md:grid-cols-[20rem_minmax(0,1fr)]">
            <SignalsPanel
              price={price}
              news={summariseNews(news)}
              loading={loading}
              unknownSymbol={unknownSymbol}
            />
            <NewsSection
              items={news?.items ?? []}
              provenance={newsProvenance}
              loading={loading}
              state={loading ? "loading" : (news?.state ?? "unavailable")}
              unknownSymbol={unknownSymbol}
            />
          </div>
        </section>

        <ResearchLinks symbol={ticker} listedName={listedName} fundamentals={fundamentals} />
      </div>
    </>
  );
}
