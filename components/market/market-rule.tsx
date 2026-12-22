"use client";

import { useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import {
  buildMoveRule,
  nearestMover,
  positionOnRule,
  type Mover,
} from "@/lib/market/summary";
import { formatRupees, formatSignedPercent } from "@/lib/format";
import { useScrub } from "@/components/ui/use-scrub";
import { followInPlace, hrefFor } from "@/components/home/location";
import { moveDirection } from "@/components/home/navigation";
import { FIELD_MOVE } from "./index-reading";

const MARK = { up: "var(--field-up)", down: "var(--field-down)", flat: "var(--field-ink)" };
/** Where the companies' marks stand on the rule. */
const RULE_Y = 60;

/** "−2%", "0", "+1.5%". */
function markLabel(value: number): string {
  if (value === 0) return "0";
  return `${value > 0 ? "+" : "−"}${Math.abs(value)}%`;
}

/**
 * Every Nifty 50 company as a mark on one rule, at its move for the session.
 *
 * The gainers and losers are its two ends, and the state of the market is where
 * the marks crowd. The hairline picks out one company at a time: slide it with
 * a mouse or a finger, or step through with the arrow keys.
 */
export function MarketRule({ movers }: { movers: Mover[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const rule = buildMoveRule(movers.map((mover) => mover.changePercent));
  const scrub = useScrub(
    (fraction) => {
      if (!rule) return;
      setPicked(movers[nearestMover(movers, rule.from + fraction * (rule.to - rule.from))].symbol);
    },
    { hover: true },
  );
  if (!rule) return null;

  // Until one is picked, the company that moved most either way.
  const largest = movers.reduce((best, mover) =>
    Math.abs(mover.changePercent) > Math.abs(best.changePercent) ? mover : best,
  );
  const current = movers.find((mover) => mover.symbol === picked) ?? largest;
  const direction = moveDirection(current.changePercent) ?? "flat";
  const crowded = rule.marks.filter((mark) => mark.major).length > 6;

  return (
    <div className="mt-10 sm:mt-12">
      <p className="text-sm text-field-quiet">
        All {movers.length} companies by their move. Slide to pick one.
      </p>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <span className="w-full truncate text-xl font-semibold sm:w-auto">{current.name}</span>
          <span className={`text-lg font-semibold tabular-nums ${FIELD_MOVE[direction]}`}>
            {formatSignedPercent(current.changePercent)}
          </span>
          <span className="text-base tabular-nums text-field-quiet">{formatRupees(current.price)}</span>
        </p>
        <a
          href={hrefFor(current.symbol)}
          onClick={(event) => followInPlace(event, current.symbol)}
          className="inline-flex h-11 items-center gap-2 rounded-lg border border-field-line px-4 text-base font-medium outline-none transition-colors hover:bg-field-raised focus-visible:ring-2 focus-visible:ring-field-ink max-sm:w-full max-sm:justify-center"
        >
          Screen this company<span className="sr-only">: {current.name}</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </a>
      </div>

      <div
        {...scrub}
        onPointerDown={(event) => {
          scrub.onPointerDown(event);
          // So the arrow keys carry on from where the pointer left off.
          if (event.pointerType !== "touch") {
            event.preventDefault();
            input.current?.focus({ preventScroll: true });
          }
        }}
        className="relative mt-5 h-32 cursor-ew-resize touch-pan-y select-none"
      >
        <input
          ref={input}
          type="range"
          min={0}
          max={movers.length - 1}
          step={1}
          value={movers.indexOf(current)}
          onChange={(event) => setPicked(movers[Number(event.target.value)].symbol)}
          aria-label="Nifty 50 companies, from the biggest fall to the biggest rise"
          aria-valuetext={`${current.name}, ${formatSignedPercent(current.changePercent)}`}
          className="peer pointer-events-none absolute inset-x-0 top-0 h-full w-full opacity-0"
        />

        <svg className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          {rule.marks.map((mark) => (
            <line
              key={mark.value}
              x1={`${mark.at}%`}
              x2={`${mark.at}%`}
              y1={RULE_Y}
              y2={RULE_Y + (mark.major ? 22 : 10)}
              stroke="var(--field-quiet)"
              strokeWidth={mark.value === 0 ? 3 : mark.major ? 2 : 1}
            />
          ))}
          <line x1="0" x2="100%" y1={RULE_Y} y2={RULE_Y} stroke="var(--field-line)" />
          {movers.map((mover) => {
            const at = `${positionOnRule(rule, mover.changePercent)}%`;
            return (
              <line
                key={mover.symbol}
                x1={at}
                x2={at}
                y1={14}
                y2={RULE_Y - 4}
                stroke={MARK[moveDirection(mover.changePercent) ?? "flat"]}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            );
          })}
        </svg>

        {rule.marks
          .filter((mark) => mark.major)
          .map((mark) => (
            <span
              key={mark.value}
              aria-hidden="true"
              style={{ left: `${mark.at}%` }}
              className={`absolute top-[5.5rem] text-sm tabular-nums text-field-quiet ${
                mark.at === 0 ? "" : mark.at === 100 ? "-translate-x-full" : "-translate-x-1/2"
              } ${crowded && !Number.isInteger(mark.value / (rule.step * 2)) ? "max-sm:hidden" : ""}`}
            >
              {markLabel(mark.value)}
            </span>
          ))}

        <span
          aria-hidden="true"
          style={{ left: `${positionOnRule(rule, current.changePercent)}%` }}
          className="settle pointer-events-none absolute top-0 h-[5.25rem] w-1 -translate-x-1/2 rounded-full bg-field-ink shadow-[0_0_0_3px_var(--field)] before:absolute before:-left-1.5 before:-top-1 before:h-4 before:w-4 before:rounded-full before:bg-field-ink before:content-[''] peer-focus-visible:shadow-[0_0_0_3px_var(--field),0_0_0_5px_var(--field-up)]"
        />
      </div>
    </div>
  );
}
