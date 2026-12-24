import type { Peers } from "@/types";
import { ArrowRight } from "lucide-react";
import { followInPlace, hrefFor } from "./location";

/** Where to go next: a few companies that can be compared with this one. */
export function PeersSection({ peers }: { peers: Peers }) {
  return (
    <section aria-labelledby="peers-heading" className="border-t border-line py-10 sm:py-14">
      <h2 id="peers-heading" className="type-section">
        In the same {peers.scope}
      </h2>
      <p className="mt-2 max-w-2xl text-base text-ink-soft">
        Picked by industry and size, not by how they score.
      </p>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {peers.companies.map(({ symbol, name }) => (
          <li key={symbol}>
            <a
              href={hrefFor(symbol)}
              onClick={(event) => followInPlace(event, symbol)}
              className="flex h-full items-center justify-between gap-4 rounded-lg bg-sunk px-4 py-4 outline-none transition-colors hover:bg-line focus-visible:ring-2 focus-visible:ring-ink"
            >
              <span className="text-base font-semibold">{name}</span>
              <ArrowRight className="h-4 w-4 shrink-0 text-ink-quiet" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
