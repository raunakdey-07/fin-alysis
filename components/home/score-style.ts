import type { ScoreVerdict, SignalsState } from "@/lib/metrics";

/**
 * One scale, one label, one colour.
 *
 * The verdict comes from the score itself, so a card can never render as
 * "mixed" in amber while the headline calls it strong. There is no second
 * threshold table to drift out of step.
 *
 * Teal is reserved for a favourable reading and amber for a cautious one. The
 * middle and the unknown stay in plain ink, so the two colours keep meaning
 * something.
 */
export type DisplayVerdict = ScoreVerdict | "unknown";

export const VERDICT_STYLE: Record<DisplayVerdict, { label: string; text: string }> = {
  favourable: { label: "Favourable", text: "text-accent-ink" },
  mixed: { label: "Mixed", text: "text-ink" },
  cautious: { label: "Cautious", text: "text-caution-ink" },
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
