import { topMovers, type Mover } from "@/lib/market/summary";
import { formatRupees, formatSignedPercent } from "@/lib/format";
import { followInPlace, hrefFor } from "@/components/home/location";

function MoverList({
  title,
  movers,
  none,
  tone,
  widest,
}: {
  title: string;
  movers: Mover[];
  none: string;
  tone: "up" | "down";
  /** The biggest move on either list, so the bars on both share a scale. */
  widest: number;
}) {
  return (
    <div className="min-w-0">
      <h3 className="text-lg font-semibold">{title}</h3>
      {movers.length === 0 ? (
        <p className="mt-2 text-base text-ink-soft">{none}</p>
      ) : (
        <ol className="mt-2 divide-y divide-line border-y border-line">
          {movers.map((mover) => (
            <li key={mover.symbol}>
              <a
                href={hrefFor(mover.symbol)}
                onClick={(event) => followInPlace(event, mover.symbol)}
                className="group relative grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 rounded py-3 outline-none focus-visible:ring-2 focus-visible:ring-ink"
              >
                <span className="truncate text-base font-medium group-hover:underline group-hover:underline-offset-4">
                  {mover.name}
                </span>
                <span
                  className={`text-right text-lg font-semibold tabular-nums ${
                    tone === "up" ? "text-accent-ink" : "text-caution-ink"
                  }`}
                >
                  {formatSignedPercent(mover.changePercent)}
                </span>
                <span className="self-center" aria-hidden="true">
                  <span
                    style={{ width: `${(Math.abs(mover.changePercent) / widest) * 100}%` }}
                    className={`block h-1.5 min-w-1 rounded-full ${tone === "up" ? "bg-accent" : "bg-caution"}`}
                  />
                </span>
                <span className="text-right text-sm tabular-nums text-ink-quiet">
                  {formatRupees(mover.price)}
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function Movers({ movers, open }: { movers: Mover[]; open: boolean }) {
  const { gainers, losers } = topMovers(movers);
  const widest = Math.max(...[...gainers, ...losers].map((mover) => Math.abs(mover.changePercent)), 0.01);
  const rose = open ? "is up" : "rose";
  const fell = open ? "is down" : "fell";

  return (
    <div className="mt-8 grid gap-x-16 gap-y-10 md:grid-cols-2">
      <MoverList title="Gainers" movers={gainers} none={`No Nifty 50 company ${rose}.`} tone="up" widest={widest} />
      <MoverList title="Losers" movers={losers} none={`No Nifty 50 company ${fell}.`} tone="down" widest={widest} />
    </div>
  );
}
