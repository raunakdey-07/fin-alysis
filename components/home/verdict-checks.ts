import { calculateMetrics, describeVerdict, ONE_OFF_PE_BELOW, type ScreeningVerdict } from "@/lib/metrics";
import { figureScales, type FigureScale } from "@/lib/metrics/scales";
import { formatMultiple, formatPercent, formatRupees } from "@/lib/format";
import type { StockFundamentals } from "@/types";

/** This near to the edge of a band, the side a figure falls on says little. */
const NEAR_AN_EDGE = 0.05;

const PLACE: Record<ScreeningVerdict["label"], string> = {
  above: "above the middle",
  middle: "around the middle",
  below: "below the middle",
  "insufficient-data": "nothing",
};

const show = (scale: FigureScale, value: number) =>
  scale.group === "valuation" ? formatMultiple(value) : formatPercent(value);

/**
 * Whether the reading hangs on one figure that is right beside a band's edge.
 *
 * Bands are steps, so an ROE of 17.9% and one of 18% score ten points apart.
 * When a step that small would change the word at the top of the card, the
 * reader should know that it is close, and which figure decides it.
 */
function closeCall(fundamentals: StockFundamentals, verdict: ScreeningVerdict): string | null {
  const { sectorProfile } = calculateMetrics(fundamentals);
  let nearest: { distance: number; text: string } | null = null;

  for (const scale of figureScales(sectorProfile)) {
    const value = fundamentals[scale.key];
    if (value === null || value <= 0) continue;
    for (const { from: edge } of scale.zones.slice(1)) {
      const distance = Math.abs(value - edge) / edge;
      if (distance > NEAR_AN_EDGE || (nearest && distance >= nearest.distance)) continue;
      const across = Number((value < edge ? edge + scale.step : edge - scale.step).toFixed(2));
      const other = describeVerdict(calculateMetrics({ ...fundamentals, [scale.key]: across }));
      if (other.label === verdict.label) continue;
      nearest = {
        distance,
        text: `This is a close call. With ${scale.label === "Dividend yield" ? "the dividend yield" : scale.label} at ${show(scale, across)} instead of ${show(scale, value)}, it would score ${PLACE[other.label]}.`,
      };
    }
  }
  return nearest?.text ?? null;
}

/**
 * What the scales cannot show, and what to do about it.
 *
 * Strengths and concerns used to be listed here as well. Every one of them was
 * a row on the scales below, with the same figure and the same word. What is
 * left is what a band has no place for: a loss, a negative net worth, a one-off
 * gain, figures that were never published, and a reading that hangs on a
 * hair's breadth. Most companies have none, and then nothing is said.
 */
export function buildChecks(fundamentals: StockFundamentals, verdict: ScreeningVerdict): string[] {
  const { eps, peRatio, roe, bookValue } = fundamentals;
  const checks: string[] = [];

  if (eps !== null && eps < 0) {
    checks.push(
      `The latest full year was a loss of ${formatRupees(Math.abs(eps))} a share. Work from cash and debt rather than earnings.`,
    );
  } else if (peRatio === null) {
    checks.push(
      eps === null
        ? "No P/E was published. Confirm the earnings in the annual report."
        : "No P/E was published, although the latest full year was not a loss. Confirm the earnings in the annual report.",
    );
  } else if (peRatio > 0 && peRatio < ONE_OFF_PE_BELOW) {
    checks.push(
      `A P/E of ${formatMultiple(peRatio)} usually means a one-off gain in the year's earnings. Look for exceptional items in the annual report.`,
    );
  }
  if (bookValue !== null && bookValue < 0) {
    checks.push("The company owes more than it owns. Read the balance sheet and the debt schedule first.");
  } else if (roe === null) {
    checks.push("No return on equity was published. Confirm it in the annual report.");
  }
  if (verdict.coverage < 0.6) {
    checks.push(`Only ${Math.round(verdict.coverage * 100)}% of the figures behind these scores were published.`);
  }
  const close = closeCall(fundamentals, verdict);
  if (close) checks.push(close);
  return checks;
}
