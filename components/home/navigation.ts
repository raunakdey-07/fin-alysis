/**
 * Small rules the page applies when the company changes (#58, #61).
 */

/**
 * Up, down or flat, judged on the move as the page prints it (two decimals),
 * so a move shown as "0.00%" is never coloured as a rise. The header used
 * `>= 0` and the Recent trading card `> 0`, so the same move was green in one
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

const tickerOf = (symbol: string) => symbol.replace(/\.NS$/i, '').toUpperCase();

/**
 * Names the reader has already been shown, in a search result or on the market
 * page. The heading uses one until the company's own answer arrives. The full
 * list stays on the server: it was the largest file the page loaded (#113).
 */
const seenNames = new Map<string, string>();

export function rememberNames(companies: readonly { symbol: string; name: string }[]): void {
  for (const { symbol, name } of companies) seenNames.set(tickerOf(symbol), name);
}

/**
 * The name to show for a company: the provider's, then the stock list's, which
 * the server sends with every answer, then one seen earlier, then the ticker.
 */
export function companyDisplayName(
  providerName: string | null | undefined,
  listedName: string | null | undefined,
  symbol: string,
): string {
  const ticker = tickerOf(symbol);
  return providerName?.trim() || listedName?.trim() || seenNames.get(ticker) || ticker;
}

/** The tab title of the market page, the same as the layout's. */
export const DEFAULT_TITLE = 'Fin-alysis: Learn to read NSE companies';

/** A function of its own, because a component may not write to the document. */
export function setDocumentTitle(title: string): void {
  document.title = title;
}

/** The browser tab title for a company, so tabs and shared links say which. */
export function documentTitle(name: string): string {
  return `${name} · Fin-alysis`;
}
