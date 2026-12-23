"use client";

import { CompanyPage } from "@/components/home/company-page";
import { CompanySearch } from "@/components/home/company-search";
import { goTo, useHydrated, useLocationSymbol } from "@/components/home/location";
import { OpenSourceBand, SiteFooter } from "@/components/home/site-footer";
import { SiteHeader } from "@/components/home/site-header";
import { MarketPage } from "@/components/market/market-page";
import { DisclaimerGate } from "@/components/disclaimer-modal";

/** The market when the address names no company, and that company when it does. */
export default function Page() {
  const hydrated = useHydrated();
  const symbol = useLocationSymbol();

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-surface focus:px-4 focus:py-2 focus:text-base focus:text-ink focus:shadow"
      >
        Skip to content
      </a>

      <div className="bg-field text-field-ink">
        <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
          <SiteHeader onMarket={symbol === null} />
          <div className="mt-3">
            <CompanySearch symbol={symbol} onSelect={goTo} />
          </div>
        </div>
      </div>

      <main id="main" tabIndex={-1} className="outline-none">
        {symbol ? <CompanyPage key={symbol} symbol={symbol} /> : <MarketPage ready={hydrated} />}
      </main>

      <OpenSourceBand />
      <SiteFooter />

      {/*
        Rendered last so the dialog's own heading sits after the page heading in
        the accessibility outline, whether or not the portal has mounted yet.
      */}
      <DisclaimerGate />
    </>
  );
}
