import { useRef } from "react";
import type { SectorProfile } from "@/lib/metrics";
import {
  positionOn,
  zoneFor,
  type FigureScale,
  type ScaleKey,
  type ScaleZone,
} from "@/lib/metrics/scales";
import type { EducationKey } from "@/lib/education";
import { formatMultiple, formatPercent } from "@/lib/format";
import { MetricExplanation } from "@/components/ui/metric-explanation";
import { useScrub } from "@/components/ui/use-scrub";
import { formatPoints, pointsClass } from "./score-style";

const LABEL: Record<ScaleKey, { name: string; explain: EducationKey }> = {
  roe: { name: "ROE", explain: "roe" },
  roce: { name: "ROCE", explain: "roce" },
  dividendYield: { name: "Dividend yield", explain: "dividendYield" },
  peRatio: { name: "P/E", explain: "peRatio" },
  pbRatio: { name: "P/B", explain: "pbRatio" },
};

export function figureName(key: ScaleKey): string {
  return LABEL[key].name;
}

export function formatFigure(key: ScaleKey, value: number | null): string {
  return key === "peRatio" || key === "pbRatio" ? formatMultiple(value) : formatPercent(value);
}

function zoneFill(delta: number): string {
  if (delta >= 10) return "bg-accent-wash-strong";
  if (delta > 0) return "bg-accent-wash";
  if (delta === 0) return "bg-sunk";
  return delta <= -15 ? "bg-caution-wash-strong" : "bg-caution-wash";
}

/**
 * One figure on its sector's scale.
 *
 * The bar is the sector's bands, with the points each one is worth printed on
 * it. The hairline is the figure. Drag or tap anywhere on the bar to move it. A
 * native range input underneath takes the arrow keys and speaks to screen readers.
 */
export function FigureRow({
  symbol,
  scale,
  profile,
  published,
  trial,
  blank,
  points,
  onTry,
}: {
  symbol: string;
  scale: FigureScale;
  profile: SectorProfile;
  /** The figure as published, or null. */
  published: number | null;
  /** The value the reader has moved it to, or null. */
  trial: number | null;
  /** Why there is no figure, when the reason is known: "Loss-making". */
  blank: string | null;
  /** Points this figure contributes, or null when it contributed nothing. */
  points: number | null;
  onTry: (value: number) => void;
}) {
  const { name, explain } = LABEL[scale.key];
  const value = trial ?? published;
  const zone = value === null ? null : zoneFor(scale, value, profile);
  // Zero is the absence of a dividend, not a small one.
  const word =
    scale.key === "dividendYield" && value === 0 ? "No dividend" : (zone?.word ?? "");
  const offScale = value !== null && (value > scale.max || value < 0);
  const smallest = scale.group === "valuation" ? scale.step : 0;
  const input = useRef<HTMLInputElement>(null);
  const scrub = useScrub((fraction) => {
    const stepped = Math.round((fraction * scale.max) / scale.step) * scale.step;
    onTry(Number(Math.max(smallest, Math.min(scale.max, stepped)).toFixed(4)));
  });
  /** Keep a zone's points clear of the hairline when the hairline is inside it. */
  const besideMarker = (band: ScaleZone) =>
    value === null || band !== zone
      ? "justify-center"
      : value > (band.from + band.to) / 2
        ? "justify-start pl-2.5"
        : "justify-end pr-2.5";

  return (
    <div className="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-2 py-3.5 lg:grid-cols-[13rem_minmax(0,1fr)_3.5rem] lg:gap-x-8">
      <div>
        <p className="flex items-center text-base text-ink-soft">
          {name}
          <MetricExplanation metric={explain} />
        </p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
          {value === null ? (
            <span className="text-base text-ink-quiet">{blank ?? "Not published"}</span>
          ) : (
            <>
              <span
                className={`text-lg font-semibold tabular-nums ${
                  trial !== null
                    ? "underline decoration-dashed decoration-2 underline-offset-4"
                    : ""
                }`}
              >
                {formatFigure(scale.key, value)}
              </span>
              <span className="text-sm text-ink-quiet">
                {trial !== null && published !== null
                  ? `published ${formatFigure(scale.key, published)}`
                  : `${word}${offScale ? ", off the scale" : ""}`}
              </span>
            </>
          )}
        </p>
      </div>

      <p
        className={`mt-1 text-right text-lg font-semibold leading-7 tabular-nums lg:order-last ${
          points === null ? "text-ink-quiet" : pointsClass(points)
        }`}
      >
        <span className="sr-only">Points: </span>
        {points === null ? "–" : formatPoints(points)}
      </p>

      <div className="relative col-span-2 h-14 lg:col-span-1">
        <div className="absolute inset-x-0 top-1 flex h-7 gap-0.5" aria-hidden="true">
          {scale.zones.map((band) => (
            <span
              key={band.from}
              style={{ width: `${((band.to - band.from) / scale.max) * 100}%` }}
              className={`flex min-w-0 items-center text-sm tabular-nums text-ink-soft first:rounded-l-md last:rounded-r-md ${besideMarker(
                band,
              )} ${zoneFill(band.delta)}`}
            >
              {/* A sliver has no room for its points; the row states them. */}
              {(band.to - band.from) / scale.max >= 0.06 ? formatPoints(band.delta) : null}
            </span>
          ))}
        </div>

        {scale.zones.slice(1).map((band) => (
          <span
            key={band.from}
            aria-hidden="true"
            style={{ left: `${positionOn(scale, band.from)}%` }}
            className="absolute top-9 -translate-x-1/2 text-sm tabular-nums text-ink-quiet"
          >
            {band.from}
          </span>
        ))}

        {value !== null && published !== null ? (
          <>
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
              className="peer/bar absolute inset-x-0 -top-1.5 z-10 h-11 cursor-ew-resize touch-pan-y"
            />
            <input
              ref={input}
              type="range"
              min={smallest}
              max={scale.max}
              step={scale.step}
              value={Math.max(smallest, Math.min(scale.max, value))}
              onChange={(event) => onTry(Number(event.target.value))}
              aria-label={`Try another ${name}`}
              aria-valuetext={`${formatFigure(scale.key, value)}, ${word.toLowerCase()}, ${
                points === null ? "no points" : `${formatPoints(points)} points`
              }`}
              className="peer pointer-events-none absolute inset-x-0 top-0 h-9 w-full opacity-0"
            />
            {trial !== null ? (
              <span
                aria-hidden="true"
                style={{ left: `${positionOn(scale, published)}%` }}
                className="absolute top-0 h-9 -translate-x-1/2 border-l-2 border-dashed border-ink-quiet"
              />
            ) : null}
            <span
              key={symbol}
              aria-hidden="true"
              style={{ left: `${positionOn(scale, value)}%` }}
              className="settle pointer-events-none absolute -top-1 h-[2.375rem] w-1 -translate-x-1/2 rounded-full bg-ink shadow-[0_0_0_3px_var(--page)] before:absolute before:-left-1.5 before:-top-0.5 before:h-4 before:w-4 before:rounded-full before:bg-ink before:content-[''] peer-hover/bar:before:scale-125 peer-focus-visible:shadow-[0_0_0_3px_var(--page),0_0_0_6px_var(--accent)]"
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
