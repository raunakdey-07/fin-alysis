import type { IndexReading } from "@/lib/market/summary";
import { formatLevel, formatSignedLevel, formatSignedPercent } from "@/lib/format";
import { moveDirection } from "@/components/home/navigation";

export const FIELD_MOVE = {
  up: "text-field-up",
  down: "text-field-down",
  flat: "text-field-quiet",
} as const;
const STROKE = { up: "var(--field-up)", down: "var(--field-down)", flat: "var(--field-quiet)" };

const HEIGHT = 40;

/** The session as a line, with the previous close as the level it is judged against. */
function SessionLine({ index }: { index: IndexReading }) {
  if (index.line.length < 2) return <div className="h-16" aria-hidden="true" />;

  const levels = [index.previousClose, ...index.line.map(([, level]) => level)];
  const low = Math.min(...levels);
  const span = Math.max(...levels) - low || 1;
  const y = (level: number) => HEIGHT - 2 - ((level - low) / span) * (HEIGHT - 4);

  return (
    <svg
      viewBox={`0 0 100 ${HEIGHT}`}
      preserveAspectRatio="none"
      className="mt-2 h-16 w-full overflow-visible"
      aria-hidden="true"
    >
      <line
        x1="0"
        x2="100"
        y1={y(index.previousClose)}
        y2={y(index.previousClose)}
        stroke="var(--field-quiet)"
        strokeDasharray="3 4"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points={index.line.map(([at, level]) => `${(at * 100).toFixed(2)},${y(level).toFixed(2)}`).join(" ")}
        fill="none"
        stroke={STROKE[moveDirection(index.changePercent) ?? "flat"]}
        strokeWidth="2"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function IndexPanel({ index }: { index: IndexReading }) {
  return (
    <div className="min-w-0">
      <h2 className="text-base text-field-quiet">{index.name}</h2>
      <p className="mt-0.5 text-[1.375rem] leading-tight font-semibold tracking-tight tabular-nums min-[400px]:text-2xl sm:text-[1.75rem]">
        {formatLevel(index.level)}
      </p>
      <p
        className={`mt-1 flex flex-wrap gap-x-2 text-base font-semibold tabular-nums ${
          FIELD_MOVE[moveDirection(index.changePercent) ?? "flat"]
        }`}
      >
        <span>{formatSignedLevel(index.change)}</span>
        <span>{formatSignedPercent(index.changePercent)}</span>
      </p>
      <SessionLine index={index} />
    </div>
  );
}
