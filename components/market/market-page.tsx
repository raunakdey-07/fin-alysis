"use client";

import { useEffect, useRef, useState } from "react";
import type { NewsPayload } from "@/app/api/news/route";
import { indexNotes, marketHeadline, type MarketPayload } from "@/lib/market/summary";
import { formatExchangeDateTime } from "@/lib/format";
import { RESEARCH_HOMES } from "@/lib/research-links";
import { DEFAULT_TITLE, rememberNames, setDocumentTitle } from "@/components/home/navigation";
import { NewsSection } from "@/components/home/news-section";
import { MARKET_URLS } from "@/components/home/early-requests";
import { keepHeadlines } from "@/components/home/fill-gaps";
import { keptAnswer, loadThenRefresh } from "@/components/home/page-load";
import { LinkGrid } from "@/components/home/research-links";
import { IndexPanel } from "./index-reading";
import { MarketRule } from "./market-rule";
import { MoodPanel } from "./mood-panel";
import { Movers } from "./movers";

const REFRESH_MS = 60_000;
/** A reading older than this is replaced when the reader comes back to the tab. */
const OLD_READING_MS = 5 * 60_000;

const MINUTE_MS = 60_000;
/** Just under the refresh, so a refresh always asks. */
const FRESH_READING_MS = 55_000;
/** Headlines are not re-read every minute with the prices. */
const FRESH_NEWS_MS = 5 * MINUTE_MS;
const OLD_NEWS_MS = 30 * MINUTE_MS;

/** While trading, two minutes is old. After the close nothing moves. */
const isOldReading = (market: MarketPayload, ageMs: number) =>
  ageMs > (market.session === "open" ? 2 : 10) * MINUTE_MS;

/** The front page: where the market is, who moved it, and what is being written. */
export function MarketPage({ ready }: { ready: boolean }) {
  const [reading, setReading] = useState(() => keptAnswer<MarketPayload>(MARKET_URLS.figures));
  const [headlines, setHeadlines] = useState(() => keptAnswer<NewsPayload>(MARKET_URLS.news));
  const latest = useRef<{ open: boolean; at: number }>({ open: false, at: 0 });

  useEffect(() => {
    // Wait for the real address, so a link to a company never asks for this.
    if (!ready) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };

    const load = () => {
      latest.current.at = Date.now();
      void loadThenRefresh<MarketPayload>(MARKET_URLS.figures, options, {
        freshMs: FRESH_READING_MS,
        isOld: isOldReading,
        show: (answer) => {
          if (answer.data) {
            latest.current.open = answer.data.session === "open";
            rememberNames(answer.data.movers);
          }
          setReading(answer);
        },
      });
      void loadThenRefresh<NewsPayload>(MARKET_URLS.news, options, {
        freshMs: FRESH_NEWS_MS,
        isOld: (news, ageMs) => Boolean(news.beingReplaced) || ageMs > OLD_NEWS_MS,
        fillGaps: keepHeadlines,
        show: setHeadlines,
      });
    };

    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const age = Date.now() - latest.current.at;
      if (age >= OLD_READING_MS || (latest.current.open && age >= REFRESH_MS - 1000)) load();
    };

    load();
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [ready]);

  useEffect(() => {
    if (ready) setDocumentTitle(DEFAULT_TITLE);
  }, [ready, reading]);

  const loading = reading === null;
  const newsLoading = headlines === null;
  const news = headlines?.data ?? null;
  // Whether the market is trading now is not known from an old reading.
  const market: MarketPayload | null =
    reading?.data && isOldReading(reading.data, reading.ageMs)
      ? { ...reading.data, session: "closed", stale: true }
      : (reading?.data ?? null);
  const rateLimited = reading?.errorCode === "RATE_LIMITED";
  const open = market?.session === "open";
  const readAt = formatExchangeDateTime(market?.quotedAt);
  const warnings = reading?.provenance?.warnings ?? [];

  return (
    <>
      <div className="overflow-x-clip bg-field text-field-ink" data-before-script={ready ? undefined : ""}>
        <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
          <section aria-labelledby="market-heading" className="pb-8 pt-10 sm:pt-14">
            <div className="grid items-start gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_30rem]">
              <div>
                <h1 id="market-heading" className="type-company max-w-xl text-balance">
                  {/* Kept together, so no line ends in "Nifty". */}
                  {marketHeadline(market).replace("Nifty 50", "Nifty\u00a050")}
                </h1>
                <p className="mt-4 text-base text-pretty text-field-quiet" role={loading ? "status" : undefined}>
                  {loading
                    ? "Reading the market…"
                    : market
                      ? `${market.stale ? "Last reading" : open ? "Trading now" : "Market closed"}. Prices as of ${readAt ?? "an unrecorded time"}.`
                      : rateLimited
                        ? "Too many requests from this connection. This page tries again by itself in a minute."
                        : "The market figures could not be read just now. Company pages may still work."}
                </p>
                {warnings.map((warning) => (
                  <p key={warning} className="mt-1 max-w-md text-sm leading-relaxed text-field-down">
                    {warning}
                  </p>
                ))}
              </div>

              {loading ? (
                <div className="h-44" aria-hidden="true" />
              ) : market && market.indices.length > 0 ? (
                <div>
                  <div className="grid grid-cols-2 gap-x-6 sm:gap-x-10">
                    {market.indices.map((index) => (
                      <IndexPanel key={index.symbol} index={index} />
                    ))}
                  </div>
                  <p className="mt-3 text-sm text-field-quiet">Dashed line: previous close.</p>
                  {indexNotes(market).map((note) => (
                    <p key={note} className="mt-1 text-sm text-field-quiet">
                      {note}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>

            {market && market.movers.length > 0 ? (
              <MarketRule movers={market.movers} />
            ) : loading ? (
              <div className="mt-10 h-72 sm:h-60" aria-hidden="true" />
            ) : null}
          </section>
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        {market && market.movers.length > 0 ? (
          <section aria-labelledby="movers-heading" className="py-10 sm:py-14">
            <h2 id="movers-heading" className="type-section">
              Top gainers and losers
            </h2>
            <p className="mt-2 max-w-2xl text-base text-ink-soft">
              From the Nifty 50 only
              {market.stale ? `, as of ${readAt}` : ""}.
            </p>
            <Movers movers={market.movers} open={open} />
          </section>
        ) : null}

        <section aria-labelledby="mood-heading" className="border-t border-line py-10 first:border-t-0 sm:py-14">
          <h2 id="mood-heading" className="type-section">
            Mood and news
          </h2>
          <div className="mt-8 grid gap-x-16 gap-y-10 md:grid-cols-[20rem_minmax(0,1fr)]">
            <MoodPanel market={market} news={news} loading={loading} newsLoading={newsLoading} />
            <NewsSection
              about="market"
              items={news?.items ?? []}
              provenance={headlines?.provenance ?? null}
              loading={newsLoading}
              state={newsLoading ? "loading" : (news?.state ?? "unavailable")}
              unknownSymbol={false}
              toneMethod={news?.toneMethod}
            />
          </div>
        </section>

        <section aria-labelledby="research-heading" className="border-t border-line py-10 sm:py-14">
          <h2 id="research-heading" className="type-section">
            Places to do your own research
          </h2>
          <LinkGrid links={RESEARCH_HOMES} />
        </section>
      </div>
    </>
  );
}
