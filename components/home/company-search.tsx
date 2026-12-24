"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { ApiResponse, StockSearchSuggestion } from "@/types";
import { cn } from "@/lib/utils/cn";
import { rememberNames } from "./navigation";

const QUICK_PICKS: { symbol: string; label: string }[] = [
  { symbol: "RELIANCE.NS", label: "Reliance" },
  { symbol: "TCS.NS", label: "TCS" },
  { symbol: "HDFCBANK.NS", label: "HDFC Bank" },
  { symbol: "INFY.NS", label: "Infosys" },
  { symbol: "ITC.NS", label: "ITC" },
  { symbol: "BHARTIARTL.NS", label: "Airtel" },
];

rememberNames(QUICK_PICKS.map(({ symbol, label }) => ({ symbol, name: label })));

const SECTORS = [
  "All",
  "Information Technology",
  "Banking & Financial Services",
  "FMCG & Consumer",
  "Pharma & Healthcare",
  "Auto & Mobility",
  "Energy & Utilities",
  "Metals & Mining",
  "Infrastructure & Industrials",
  "Chemicals",
  "Real Estate",
  "Telecom & Media",
  "Textiles & Apparel",
  "Agriculture",
] as const;

const SUGGESTION_CACHE_LIMIT = 8;
const SUGGESTION_TTL_MS = 10 * 60 * 1000;
const SUGGESTION_DEBOUNCE_MS = 220;
const MIN_SUGGESTION_QUERY = 2;

type SuggestionCacheEntry = { suggestions: StockSearchSuggestion[]; timestamp: number };

/** Keyed so that the same question with different casing or spacing shares a result. */
function suggestionKey(query: string, sector: string): string {
  return `${sector.toLowerCase()}::${query.toLowerCase().replace(/\s+/g, " ").trim()}`;
}

function toApiSymbol(symbol: string | null): string {
  return (symbol ?? "").replace(/\.NS$/i, "");
}

/**
 * Finding a company: the search box, the sector it searches in, and shortcuts.
 *
 * It owns everything about the search and tells the page one thing, which
 * company was picked.
 */
export function CompanySearch({
  symbol,
  onSelect,
}: {
  /** The company on screen, or null on the market page. */
  symbol: string | null;
  onSelect: (symbol: string) => void;
}) {
  const [symbolInput, setSymbolInput] = useState(toApiSymbol(symbol));
  const [shownSymbol, setShownSymbol] = useState(symbol);
  const [sector, setSector] = useState<string>("All");

  const [suggestions, setSuggestions] = useState<StockSearchSuggestion[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  const suggestionAbort = useRef<AbortController | null>(null);
  const suggestionCache = useRef<Map<string, SuggestionCacheEntry>>(new Map());
  const activeOptionRef = useRef<HTMLButtonElement>(null);

  // The listbox is scrollable, so arrow-key navigation has to bring the active
  // option into view. Without this the last option sat two pixels below the
  // visible area and was selected unseen.
  useEffect(() => {
    activeOptionRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeSuggestion, suggestions]);

  // The company on screen can change without this box: a deep link, the back
  // button, a pick further down the page. The box follows it in the same render,
  // so it never shows one company's ticker above another's figures.
  if (symbol !== shownSymbol) {
    setShownSymbol(symbol);
    setSymbolInput(toApiSymbol(symbol));
    setSuggestions([]);
    setSuggestionsOpen(false);
    setActiveSuggestion(-1);
    setSuggestionsLoading(false);
  }

  const clearSuggestions = useCallback(() => {
    suggestionAbort.current?.abort();
    setSuggestions([]);
    setSuggestionsOpen(false);
    setActiveSuggestion(-1);
    setSuggestionsLoading(false);
  }, []);

  function selectSymbol(next: string) {
    setSymbolInput(toApiSymbol(next).toUpperCase());
    setSearchMessage(null);
    clearSuggestions();
    onSelect(next);
  }

  useEffect(() => {
    const query = symbolInput.trim();

    // Nothing to look up. Whatever changed the box has already closed the list.
    if (query.length < MIN_SUGGESTION_QUERY) return;
    if (toApiSymbol(query).toUpperCase() === toApiSymbol(symbol).toUpperCase()) return;

    const key = suggestionKey(query, sector);
    const saved = suggestionCache.current.get(key);
    const known = saved && Date.now() - saved.timestamp < SUGGESTION_TTL_MS ? saved : null;

    const controller = new AbortController();
    suggestionAbort.current = controller;

    // A known answer needs no pause, because it sends no request.
    const timer = window.setTimeout(async () => {
      if (known) {
        setSuggestions(known.suggestions);
        setSuggestionsOpen(true);
        setActiveSuggestion(0);
        setSuggestionsLoading(false);
        return;
      }

      setSuggestionsLoading(true);
      setSuggestionsOpen(true);

      try {
        const params = new URLSearchParams({ q: query });
        if (sector !== "All") params.set("sector", sector);

        const response = await fetch(`/api/nse/search?${params.toString()}`, {
          signal: controller.signal,
        });
        const body: ApiResponse<StockSearchSuggestion[]> = await response.json();

        if (controller.signal.aborted) return;

        const found = body.data ?? [];
        rememberNames(found);

        // The API explains itself: a miss, a rate limit and an unsupported
        // ticker are different problems. Discarding that message and showing a
        // flat "No matches" made a rate limit look like a missing company.
        setSearchMessage(
          found.length === 0
            ? body.errorCode === "RATE_LIMITED"
              ? "Too many searches. Wait a moment, then try again."
              : (body.error ?? `No stock in the covered list matches "${query}".`)
            : null,
        );

        // Only an answer is worth keeping. A kept miss or refusal would come back
        // as an empty list with no message, long after the reason had passed.
        suggestionCache.current.delete(key);
        if (found.length > 0) {
          suggestionCache.current.set(key, { suggestions: found, timestamp: Date.now() });
        }
        while (suggestionCache.current.size > SUGGESTION_CACHE_LIMIT) {
          const oldest = suggestionCache.current.keys().next();
          if (oldest.done) break;
          suggestionCache.current.delete(oldest.value);
        }

        setSuggestions(found);
        setSuggestionsOpen(found.length > 0);
        setActiveSuggestion(found.length > 0 ? 0 : -1);
      } catch {
        if (!controller.signal.aborted) {
          clearSuggestions();
          setSearchMessage("Search is unavailable right now. Try again in a moment.");
        }
      } finally {
        if (!controller.signal.aborted) setSuggestionsLoading(false);
      }
    }, known ? 0 : SUGGESTION_DEBOUNCE_MS);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [symbolInput, sector, symbol, clearSuggestions]);

  async function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearSuggestions();
    setSearchMessage(null);

    const query = symbolInput.trim();
    if (query.length === 0) {
      setSearchMessage("Type a ticker or company name to search.");
      return;
    }

    const params = new URLSearchParams({ q: query });
    if (sector !== "All") params.set("sector", sector);

    try {
      const response = await fetch(`/api/nse/search?${params.toString()}`);
      const body: ApiResponse<StockSearchSuggestion[]> = await response.json();

      const matches = body.data ?? [];
      rememberNames(matches);
      if (matches.length === 0) {
        setSearchMessage(body.error ?? "No stock matched that search.");
        return;
      }

      // One clear answer comes first, with its namesakes behind it.
      if (matches.length > 1 && body.errorCode === "MULTIPLE_MATCHES") {
        setSearchMessage(
          `Several stocks matched: ${matches
            .slice(0, 3)
            .map((match) => match.name)
            .join(", ")}. Pick one from the list.`,
        );
        setSuggestions(matches);
        setSuggestionsOpen(true);
        setActiveSuggestion(0);
        return;
      }

      selectSymbol(matches[0].symbol);
    } catch {
      setSearchMessage("Search is unavailable right now. Try again in a moment.");
    }
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      clearSuggestions();
      return;
    }
    if (suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSuggestionsOpen(true);
      setActiveSuggestion((current) => (current < 0 ? 0 : (current + 1) % suggestions.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSuggestionsOpen(true);
      setActiveSuggestion((current) => (current <= 0 ? suggestions.length - 1 : current - 1));
    } else if (event.key === "Enter" && suggestionsOpen) {
      event.preventDefault();
      const chosen = suggestions[activeSuggestion] ?? suggestions[0];
      if (chosen) selectSymbol(chosen.symbol);
    }
  }

  const activeSuggestionId =
    activeSuggestion >= 0 ? `stock-suggestion-${suggestions[activeSuggestion]?.symbol}` : undefined;
  const showSuggestions = suggestionsOpen && !suggestionsLoading && suggestions.length > 0;

  return (
    <section aria-label="Find a company">
      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-col gap-2 sm:flex-row sm:items-stretch"
      >
        <div className="relative flex-1">
          <label htmlFor="stock-search" className="sr-only">
            Search by ticker or company name
          </label>
          <input
            id="stock-search"
            value={symbolInput}
            onChange={(event) => {
              clearSuggestions();
              setSearchMessage(null);
              setSymbolInput(event.target.value);
            }}
            onFocus={(event) => {
              // The box holds the company on screen, so typing should replace it.
              event.currentTarget.select();
              if (suggestions.length > 0) {
                setSuggestionsOpen(true);
                setActiveSuggestion((current) =>
                  current < 0 ? 0 : Math.min(current, suggestions.length - 1),
                );
              }
            }}
            onKeyDown={handleSearchKeyDown}
            onBlur={() => window.setTimeout(() => setSuggestionsOpen(false), 120)}
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showSuggestions}
            aria-controls={showSuggestions ? "stock-suggestions" : undefined}
            aria-activedescendant={showSuggestions ? activeSuggestionId : undefined}
            className="h-12 w-full rounded-lg border border-field-line bg-surface px-4 text-base text-ink outline-none placeholder:text-ink-quiet focus-visible:ring-2 focus-visible:ring-field-ink focus-visible:ring-offset-2 focus-visible:ring-offset-field"
            placeholder="Ticker or company name"
          />

          {suggestionsOpen && suggestionsLoading ? (
            <p
              role="status"
              className="absolute left-0 right-0 z-40 mt-1 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-ink-quiet shadow-lg"
            >
              Searching…
            </p>
          ) : null}

          {showSuggestions ? (
            <div className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-lg border border-line bg-surface shadow-lg">
              <ul
                id="stock-suggestions"
                role="listbox"
                aria-label="Stock suggestions"
                className="max-h-[min(24rem,50dvh)] overflow-y-auto overscroll-contain"
              >
                {suggestions.map((suggestion, index) => (
                  <li key={suggestion.symbol} role="presentation">
                    <button
                      id={`stock-suggestion-${suggestion.symbol}`}
                      ref={index === activeSuggestion ? activeOptionRef : undefined}
                      type="button"
                      role="option"
                      aria-selected={index === activeSuggestion}
                      // Keep focus in the input while the button is held. Without
                      // this, a press longer than the input's 120 ms blur timer
                      // closed the list before the click landed (#56).
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveSuggestion(index)}
                      onClick={() => selectSymbol(suggestion.symbol)}
                      className={cn(
                        "w-full touch-manipulation px-4 py-2.5 text-left",
                        index === activeSuggestion && "bg-sunk",
                      )}
                    >
                      <span className="block text-base font-medium text-ink">
                        {suggestion.name}
                      </span>
                      <span className="mt-0.5 block text-sm text-ink-quiet">
                        {suggestion.displaySymbol}, {suggestion.sector}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="flex gap-2">
          <label htmlFor="search-sector" className="sr-only">
            Search in sector
          </label>
          <select
            id="search-sector"
            value={sector}
            onChange={(event) => {
              clearSuggestions();
              setSector(event.target.value);
            }}
            className="h-12 min-w-0 flex-1 cursor-pointer rounded-lg border border-field-line bg-field-raised px-3 text-base text-field-ink outline-none focus-visible:ring-2 focus-visible:ring-field-ink sm:w-52 sm:flex-none"
          >
            {SECTORS.map((option) => (
              <option key={option} value={option} className="bg-surface text-ink">
                {option === "All" ? "All sectors" : option}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="inline-flex h-12 items-center gap-2 rounded-lg bg-field-ink px-5 text-base font-semibold text-field outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-field-ink focus-visible:ring-offset-2 focus-visible:ring-offset-field"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            Search
          </button>
        </div>
      </form>

      <div role="status" aria-live="polite">
        {searchMessage ? <p className="mt-2 text-sm text-field-ink">{searchMessage}</p> : null}
      </div>

      <ul className="-mx-2 mt-2 flex flex-wrap items-center sm:-mx-3">
        {QUICK_PICKS.map((pick) => {
          const isCurrent = symbol === pick.symbol;
          return (
            // The last one goes on a narrow phone rather than taking a row alone.
            <li key={pick.symbol} className="last:max-[27rem]:hidden">
              <button
                type="button"
                onClick={() => selectSymbol(pick.symbol)}
                aria-current={isCurrent ? "true" : undefined}
                className={cn(
                  "inline-flex h-11 items-center rounded-lg px-2 text-base outline-none transition-colors focus-visible:ring-2 focus-visible:ring-field-ink sm:px-3",
                  isCurrent
                    ? "font-semibold text-field-ink underline decoration-2 underline-offset-8"
                    : "text-field-quiet hover:text-field-ink",
                )}
              >
                {pick.label}
                <span className="sr-only">{isCurrent ? ", currently shown" : ""}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
