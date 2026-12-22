import type { ScreeningVerdict } from "@/lib/metrics";
import { formatRupees } from "@/lib/format";
import type { StockFundamentals } from "@/types";

/**
 * What the scales cannot show, and what to do about it.
 *
 * Strengths and concerns used to be listed here as well. Every one of them was
 * a row on the scales below, with the same figure and the same word. What is
 * left is what a band has no place for: a loss, a negative net worth, and
 * figures that were never published. Most companies have none, and then nothing
 * is said.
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
  }
  if (bookValue !== null && bookValue < 0) {
    checks.push("The company owes more than it owns. Read the balance sheet and the debt schedule first.");
  } else if (roe === null) {
    checks.push("No return on equity was published. Confirm it in the annual report.");
  }
  if (verdict.coverage < 0.6) {
    checks.push(`Only ${Math.round(verdict.coverage * 100)}% of the figures behind these scores were published.`);
  }
  return checks;
}
