import { ABOVE_FROM, MIDDLE_FROM, type MetricScore } from "@/lib/metrics";
import { styleFor } from "./score-style";

/**
 * One score, large, on the stretch of rule it can actually land on.
 *
 * The rule runs from the lowest score these figures can give to the highest, so
 * an 82 that cannot be beaten sits at the end instead of short of 100.
 */
export function ScoreRule({
  title,
  score,
  range,
  note,
}: {
  title: string;
  score: MetricScore;
  range: { low: number; high: number };
  /** Which way the figures count, where the title could be read the other way. */
  note?: string;
}) {
  const style = styleFor(score.verdict);
  const at = (value: number) => ((value - range.low) / (range.high - range.low)) * 100;
  const zones = [
    { part: "below", from: range.low, to: MIDDLE_FROM, fill: "bg-caution-wash-strong" },
    { part: "middle", from: MIDDLE_FROM, to: ABOVE_FROM, fill: "bg-surface" },
    { part: "above", from: ABOVE_FROM, to: range.high, fill: "bg-accent-wash-strong" },
  ];

  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold">{title}</h3>
          <p className={`text-base ${style.text}`}>
            {score.score === null ? "None of its figures were published" : style.label}
            {score.score !== null && note ? <span className="text-ink-soft">. {note}</span> : null}
          </p>
        </div>
        <p className={`type-verdict tabular-nums ${style.text}`}>
          {score.score ?? <span className="text-2xl">Not scored</span>}
        </p>
      </div>

      {score.score === null ? null : (
        <div className="relative mt-3" aria-hidden="true">
          <div className="flex h-9 gap-0.5">
            {zones.map((zone) => (
              <span
                key={zone.part}
                style={{ width: `${at(zone.to) - at(zone.from)}%` }}
                className={`first:rounded-l-md last:rounded-r-md ${zone.fill}`}
              />
            ))}
          </div>
          <div
            style={{ left: `${at(score.score)}%` }}
            className="settle absolute -top-1.5 h-12 w-1 -translate-x-1/2 rounded-full bg-ink"
          />
          <div className="relative mt-2 h-5 text-sm tabular-nums text-ink-soft">
            <span className="absolute left-0">{range.low}</span>
            <span style={{ left: `${at(MIDDLE_FROM)}%` }} className="absolute -translate-x-1/2">
              {MIDDLE_FROM}
            </span>
            <span style={{ left: `${at(ABOVE_FROM)}%` }} className="absolute -translate-x-1/2">
              {ABOVE_FROM}
            </span>
            <span className="absolute right-0">{range.high}</span>
          </div>
        </div>
      )}
    </div>
  );
}
