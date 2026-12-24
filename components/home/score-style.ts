import type { ScoreVerdict, SignalsState } from "@/lib/metrics";

/**
 * One scale, one label, one colour.
 *
 * The words come from the score itself, so a card can never say "around the
 * middle" in amber while the headline puts it above. There is no second
 * threshold table to drift out of step.
 *
 * They say where the number sits, never what to think of the company. Teal is
 * for above the middle and amber for below. The rest stays in plain ink, so the two colours keep meaning
 * something.
 */
export type DisplayVerdict = ScoreVerdict | "unknown";

export const VERDICT_STYLE: Record<DisplayVerdict, { label: string; text: string }> = {
  above: { label: "Above the middle", text: "text-accent-ink" },
  middle: { label: "Around the middle", text: "text-ink" },
  below: { label: "Below the middle", text: "text-caution-ink" },
  unknown: { label: "Not scored", text: "text-ink-quiet" },
};

export function styleFor(verdict: DisplayVerdict | null | undefined): { label: string; text: string } {
  return VERDICT_STYLE[verdict ?? "unknown"] ?? VERDICT_STYLE.unknown;
}

/**
 * The signals reading has its own vocabulary: it describes how price and
 * coverage have behaved, and passes no judgement on the company.
 */
export const SIGNALS_STYLE: Record<SignalsState, { label: string; text: string }> = {
  buoyant: { label: "Buoyant", text: "text-accent-ink" },
  steady: { label: "Steady", text: "text-ink" },
  soft: { label: "Soft", text: "text-caution-ink" },
};

/** "+5", "0" or "−8", with a real minus sign so columns of points line up. */
export function formatPoints(points: number): string {
  return points > 0 ? `+${points}` : points < 0 ? `−${Math.abs(points)}` : "0";
}

export function pointsClass(points: number): string {
  return points > 0 ? "text-accent-ink" : points < 0 ? "text-caution-ink" : "text-ink-quiet";
}
