/**
 * Small rules the page applies when the company changes (#58, #61).
 */
import { getSymbolEntry } from "@/lib/symbol-resolver";

/**
 * Up, down or flat, judged on the move as the page prints it (two decimals),
 * so a move shown as "0.00%" is never coloured as a rise. The header used
 * `>= 0` and the Recent signals card `> 0`, so the same move was green in one
 * place and flat in the other.
 */
export function moveDirection(percent: number | null | undefined): "up" | "down" | "flat" | null {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return null;
  const hundredths = Math.round(percent * 100);
  return hundredths > 0 ? "up" : hundredths < 0 ? "down" : "flat";
}

/**
 * Whether picking a company adds a browser history entry.
 *
 * It used to replace the entry every time, so after five companies Back left
 * the site. A new company is pushed; re-picking the one on screen replaces, so
 * Back never shows the same company twice.
 */
export function historyMode(currentSymbol: string, nextSymbol: string): "push" | "replace" {
  return currentSymbol.toUpperCase() === nextSymbol.toUpperCase() ? "replace" : "push";
}

/**
 * The name to show for a company: the provider's, then the stock list's, then
 * the bare ticker. When the company-figures source failed the heading read
 * "ITC" although the list knows "ITC Limited".
 */
export function companyDisplayName(providerName: string | null | undefined, symbol: string): string {
  const ticker = symbol.replace(/\.NS$/i, '').toUpperCase();
  return providerName?.trim() || getSymbolEntry(ticker)?.name?.trim() || ticker;
}

/** The tab title of the market page, the same as the layout's. */
export const DEFAULT_TITLE = 'Fin-alysis: NSE Research Tool';

/** The browser tab title for a company, so tabs and shared links say which. */
export function documentTitle(name: string): string {
  return `${name} · Fin-alysis`;
}
