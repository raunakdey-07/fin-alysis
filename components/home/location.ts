"use client";

import { useSyncExternalStore } from "react";
import { historyMode } from "./navigation";

/**
 * The URL is the single source of truth for what is shown: a company when it
 * names one, the market page when it does not.
 *
 * Reading it during render rather than in an effect matters twice over. In an
 * effect, the first render always shows the default, so every deep link fires a
 * throwaway request before switching, and reading `window` in the initial state
 * directly is a hydration mismatch, because the server had no window to read.
 * `useSyncExternalStore` gives the server a defined snapshot and the client the
 * real one, with React reconciling the two after hydration.
 */
const LOCATION_EVENT = "finalysis:symbol";

function subscribeToLocation(callback: () => void): () => void {
  window.addEventListener("popstate", callback);
  window.addEventListener(LOCATION_EVENT, callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener(LOCATION_EVENT, callback);
  };
}

/** The company a query string names, as ITC.NS, or null for the market page. */
export function symbolFromSearch(search: string): string | null {
  const fromUrl = new URLSearchParams(search).get("symbol");
  if (!fromUrl) return null;

  // The suffix is stripped BEFORE validation. Validating the dotted form first
  // rejected every URL this app writes, so picking a company from search or a
  // shortcut updated the address bar and left the previous company on screen.
  const normalized = fromUrl
    .toUpperCase()
    .trim()
    .replace(/\.NSE?$/i, "")
    .replace(/\.BO$/i, "");
  return /^[A-Z0-9&\-]{1,20}$/.test(normalized) ? `${normalized}.NS` : null;
}

export function useLocationSymbol(): string | null {
  return useSyncExternalStore(
    subscribeToLocation,
    () => symbolFromSearch(window.location.search),
    () => null,
  );
}

/**
 * False during the server render, true from the first client render onwards.
 *
 * Loading waits for this. Without the wait it fires on the first client render,
 * which still holds the server's answer for one commit, so every deep link
 * fetched the market before the company it named.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
}

function canonical(symbol: string): string {
  return `${symbol.replace(/\.NS$/i, "").toUpperCase()}.NS`;
}

/** The address of a company's page, or of the market page. */
export function hrefFor(symbol: string | null): string {
  return symbol ? `/?symbol=${encodeURIComponent(canonical(symbol))}` : "/";
}

/** Go to a company, or to the market page with null. */
export function goTo(symbol: string | null): void {
  const current = symbolFromSearch(window.location.search);
  const next = symbol ? canonical(symbol) : null;
  // A new page gets its own history entry, so Back returns to the last one (#61).
  if (historyMode(current ?? "", next ?? "") === "push") {
    window.history.pushState({}, "", hrefFor(next));
    window.scrollTo(0, 0);
    // Out of the search box, which also puts a phone's keyboard away, and to
    // the start of what changed for a keyboard or screen reader.
    document.getElementById("main")?.focus({ preventScroll: true });
  } else {
    window.history.replaceState({}, "", hrefFor(next));
  }
  window.dispatchEvent(new Event(LOCATION_EVENT));
}

/** For a link to another page of the app: follow it in place, unless it was asked to open elsewhere. */
export function followInPlace(event: React.MouseEvent, symbol: string | null): void {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  goTo(symbol);
}
