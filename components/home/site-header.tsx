"use client";

import { GitFork } from "lucide-react";
import { REPO_URL } from "@/lib/project";
import { BrandMark } from "./brand-mark";
import { followInPlace, hrefFor } from "./location";

/** The way home, and the way to the source. */
export function SiteHeader({ onMarket }: { onMarket: boolean }) {
  return (
    <header className="flex items-center justify-between gap-2 py-3">
      <a
        href={hrefFor(null)}
        onClick={(event) => followInPlace(event, null)}
        className="-ml-1 inline-flex h-11 items-center gap-2.5 rounded-lg px-1 text-lg font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-field-ink"
      >
        <BrandMark className="h-8 w-8" />
        <span>
          Fin-alysis<span className="sr-only"> home</span>
        </span>
      </a>
      <nav aria-label="Site" className="-mr-3 flex items-center text-base">
        <a
          href={hrefFor(null)}
          onClick={(event) => followInPlace(event, null)}
          aria-current={onMarket ? "page" : undefined}
          className={`inline-flex h-11 items-center rounded-lg px-3 outline-none transition-colors hover:bg-field-raised focus-visible:ring-2 focus-visible:ring-field-ink ${
            onMarket ? "font-semibold underline decoration-2 underline-offset-8" : "text-field-quiet"
          }`}
        >
          Market
        </a>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex h-11 items-center gap-2 rounded-lg px-3 outline-none transition-colors hover:bg-field-raised focus-visible:ring-2 focus-visible:ring-field-ink"
        >
          <GitFork className="h-4 w-4" aria-hidden="true" />
          <span>
            <span className="max-sm:sr-only">Open source on </span>GitHub
          </span>
        </a>
      </nav>
    </header>
  );
}
