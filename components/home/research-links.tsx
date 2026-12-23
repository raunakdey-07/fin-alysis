import type { StockFundamentals } from "@/types";
import { ExternalLink } from "lucide-react";
import { buildResearchLinks, type ResearchLink } from "@/lib/research-links";

/** Links out, each naming the site and what is there. */
export function LinkGrid({ links }: { links: readonly ResearchLink[] }) {
  return (
    <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {links.map((link) => (
        <li key={link.href}>
          <a
            href={link.href}
            target="_blank"
            rel="noreferrer noopener"
            className="flex h-full items-start justify-between gap-4 rounded-lg bg-sunk px-4 py-4 outline-none transition-colors hover:bg-line focus-visible:ring-2 focus-visible:ring-ink"
          >
            <span>
              <span className="block text-base font-semibold">{link.source}</span>
              <span className="mt-0.5 block text-sm text-ink-soft">{link.label}</span>
            </span>
            <ExternalLink className="mt-1 h-4 w-4 shrink-0 text-ink-quiet" aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * Where to read more for this company.
 *
 * Shown on every company rather than only when news failed, because "go and
 * check the primary source" is useful whether or not the headlines worked.
 */
export function ResearchLinks({
  symbol,
  listedName,
  fundamentals,
}: {
  symbol: string;
  /** The company's name in NSE's own list. */
  listedName: string | null;
  fundamentals: StockFundamentals | null;
}) {
  const links = buildResearchLinks(symbol, listedName ?? fundamentals?.companyName ?? null, fundamentals?.basis);

  return (
    <section aria-labelledby="research-heading" className="border-t border-line py-10 sm:py-14">
      <h2 id="research-heading" className="type-section">
        Go to the source
      </h2>
      <p className="mt-2 max-w-2xl text-base text-ink-soft">
        Filings, notes and disclosures, which this screen does not read.
      </p>
      <LinkGrid links={links} />
    </section>
  );
}
