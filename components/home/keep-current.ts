import { priceClock } from "@/lib/format";

/** While prices move, the page asks again this often. */
const WHILE_MOVING_MS = 60_000;
/** Otherwise, when the reader is here, or comes back, after this long. */
const WHILE_QUIET_MS = 5 * 60_000;

/**
 * Load now, then keep what is on screen current while someone is looking.
 *
 * A tab in the background asks for nothing. Coming back to it asks at once if
 * the reading is old. While a part of the page is missing it asks every minute
 * whatever the hour, because a source that refuses does so for about that long.
 */
export function keepCurrent(load: () => void, isMissingPart: () => boolean = () => false): () => void {
  let loadedAt = 0;
  const run = () => {
    loadedAt = Date.now();
    load();
  };
  const check = () => {
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    // A second of slack: the timer and the clock do not tick together.
    const soon = priceClock(now).moving || isMissingPart();
    if (now - loadedAt >= (soon ? WHILE_MOVING_MS : WHILE_QUIET_MS) - 1000) run();
  };

  run();
  const timer = setInterval(check, WHILE_MOVING_MS);
  document.addEventListener("visibilitychange", check);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", check);
  };
}
