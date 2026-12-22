import { FAVOURABLE_FROM, MIXED_FROM, type MetricScore } from "@/lib/metrics";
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
}: {
  title: string;
  score: MetricScore;
  range: { low: number; high: number };
}) {
  const style = styleFor(score.verdict);
  const at = (value: number) => ((value - range.low) / (range.high - range.low)) * 100;
  const zones = [
    { word: "Cautious", from: range.low, to: MIXED_FROM, fill: "bg-caution-wash-strong" },
    { word: "Mixed", from: MIXED_FROM, to: FAVOURABLE_FROM, fill: "bg-surface" },
    { word: "Favourable", from: FAVOURABLE_FROM, to: range.high, fill: "bg-accent-wash-strong" },
  ];

  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold">{title}</h3>
          <p className={`text-base ${style.text}`}>
            {score.score === null ? "None of its figures were published" : style.label}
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
                key={zone.word}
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
            <span style={{ left: `${at(MIXED_FROM)}%` }} className="absolute -translate-x-1/2">
              {MIXED_FROM}
            </span>
            <span style={{ left: `${at(FAVOURABLE_FROM)}%` }} className="absolute -translate-x-1/2">
              {FAVOURABLE_FROM}
            </span>
            <span className="absolute right-0">{range.high}</span>
          </div>
        </div>
      )}
    </div>
  );
}
