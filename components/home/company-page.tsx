"use client";

import { useEffect, useState } from "react";
import type { MetricsPayload } from "@/app/api/metrics/route";
import type { NewsPayload } from "@/app/api/news/route";
import type { StockPrice } from "@/types";
import { priceClock } from "@/lib/format";
import { MetricExplanation } from "@/components/ui/metric-explanation";
import { CompanyHero } from "./company-hero";
import { FigureScales } from "./figure-scales";
import { companyDisplayName, documentTitle, setDocumentTitle } from "./navigation";
import { NewsSection } from "./news-section";
import { companyUrls, priceUrl } from "./early-requests";
import { keepCurrent } from "./keep-current";
import { keepFigures, keepHeadlines, newsFailed } from "./fill-gaps";
import { describeLoadFailure, keptAnswer, loadIfSlow, loadThenRefresh, type Answer } from "./page-load";
import { PeersSection } from "./peers-section";
import { ResearchLinks } from "./research-links";
import { SignalsPanel } from "./signals-panel";
import type { NewsSummary } from "./signals-display";
import { VerdictSection } from "./verdict-section";

const MINUTE_MS = 60_000;
/** Not asked for again within this. Just under the refresh, so a refresh always asks. */
const FRESH_FIGURES_MS = 55_000;
const FRESH_NEWS_MS = 4 * MINUTE_MS;
/** Older copies than these are shown, marked, and replaced. */
const OLD_FIGURES_MS = { moving: 3 * MINUTE_MS, quiet: 10 * MINUTE_MS };
const OLD_NEWS_MS = 30 * MINUTE_MS;

const figuresAreOld = (_: MetricsPayload, ageMs: number) =>
  ageMs > (priceClock(Date.now()).moving ? OLD_FIGURES_MS.moving : OLD_FIGURES_MS.quiet);
const newsIsOld = (news: NewsPayload, ageMs: number) => Boolean(news.beingReplaced) || ageMs > OLD_NEWS_MS;

/**
 * An old copy still says its price was "live", because it was when the server
 * wrote it. Marking it as the last known price keeps its moves from being
 * counted as today's.
 */
function asRead(answer: Answer<MetricsPayload>): MetricsPayload | null {
  const metrics = answer.data;
  if (!metrics?.quote || !figuresAreOld(metrics, answer.ageMs)) return metrics;
  return { ...metrics, quote: { ...metrics.quote, freshness: { kind: "stale-cache", ageMs: answer.ageMs } } };
}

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

/**
 * One company: its price, its screening readings, its figures and its news.
 *
 * Mounted anew for each company, so nothing of the last one can be left behind.
 */
export function CompanyPage({ symbol }: { symbol: string }) {
  const ticker = symbol.replace(/\.NS$/i, "");
  const urls = companyUrls(ticker);
  /** The whole answer, failures included: it says why a source did not answer. */
  const [figures, setFigures] = useState(() => keptAnswer<MetricsPayload>(urls.figures));
  /** The price by itself, shown until the whole answer is here. */
  const [firstPrice, setFirstPrice] = useState<Answer<StockPrice> | null>(null);
  const [headlines, setHeadlines] = useState(() => keptAnswer<NewsPayload>(urls.news));

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const { figures: figuresUrl, news: newsUrl } = companyUrls(ticker);

    let waiting = keptAnswer(figuresUrl) === null;
    if (waiting) void loadIfSlow<StockPrice>(priceUrl(ticker), options, () => waiting, setFirstPrice);

    let noNews = false;
    const load = () => {
      // Side by side, and each shown when it arrives: news takes the longest.
      void loadThenRefresh<MetricsPayload>(figuresUrl, options, {
        freshMs: FRESH_FIGURES_MS,
        isOld: figuresAreOld,
        fillGaps: keepFigures,
        show: (answer) => {
          waiting = false;
          setFigures(answer);
        },
      });
      void loadThenRefresh<NewsPayload>(newsUrl, options, {
        freshMs: FRESH_NEWS_MS,
        isOld: newsIsOld,
        failed: newsFailed,
        fillGaps: keepHeadlines,
        show: (answer) => {
          noNews = answer.data !== null && newsFailed(answer.data);
          setHeadlines(answer);
        },
      });
    };

    const stop = keepCurrent(load, () => noNews);
    return () => {
      controller.abort();
      stop();
    };
  }, [ticker]);

  const loading = figures === null;
  const newsLoading = headlines === null;
  const metrics = figures ? asRead(figures) : null;
  const metricsProvenance = figures?.provenance ?? null;
  const metricsErrorCode = figures?.errorCode ?? null;
  const listedName = (figures ?? firstPrice)?.listedName ?? null;
  const news = headlines?.data ?? null;
  const newsProvenance = headlines?.provenance ?? null;

  const price = loading ? (firstPrice?.data ?? null) : (metrics?.quote ?? null);
  const fundamentals = metrics?.fundamentals ?? null;
  const companyName = companyDisplayName(fundamentals?.companyName, listedName, symbol);

  // The tab and any shared link name the company on screen (#58). Set again
  // when loading ends: Next streams the layout's metadata title in after the
  // first render, which overwrote a title set only on mount.
  useEffect(() => {
    setDocumentTitle(documentTitle(companyName));
  }, [companyName, loading]);

  const warnings = [
    ...(loading ? (firstPrice?.provenance?.warnings ?? []) : []),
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
            quoteProvenance={loading ? (firstPrice?.provenance ?? null) : (metrics?.quoteProvenance ?? metricsProvenance)}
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
          nothingLoaded ? describeLoadFailure(ticker, metricsErrorCode, figures?.retryAfterSeconds ?? null) : null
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
              news={newsLoading ? null : summariseNews(news)}
              loading={loading}
              newsLoading={newsLoading}
              unknownSymbol={unknownSymbol}
            />
            <NewsSection
              items={news?.items ?? []}
              provenance={newsProvenance}
              loading={newsLoading}
              state={newsLoading ? "loading" : (news?.state ?? "unavailable")}
              unknownSymbol={unknownSymbol}
              toneMethod={news?.toneMethod}
            />
          </div>
        </section>

        {figures?.peers ? <PeersSection peers={figures.peers} /> : null}

        <ResearchLinks symbol={ticker} listedName={listedName} fundamentals={fundamentals} />
      </div>
    </>
  );
}
