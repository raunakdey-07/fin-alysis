"use client";

import { NOT_ADVICE, NOT_REGISTERED, NOTICE_ATTRIBUTE } from "./notice-text";

export function closeNotice(): void {
  document.documentElement.setAttribute(NOTICE_ATTRIBUTE, "");
  // The button that had the focus is gone, so the page takes it.
  document.getElementById("main")?.focus({ preventScroll: true });
}

/**
 * What a reader has to know before using a number, without stopping them.
 *
 * It is there on the first visit only, whether or not it is closed (see
 * NOTICE_SCRIPT). The footer says the same on every page, and the reading on a
 * company says it is no recommendation.
 */
export function Notice() {
  return (
    <aside aria-label="Important" data-notice="" className="border-b border-line bg-caution-wash text-ink">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-x-6 gap-y-3 px-5 py-3 max-sm:flex-wrap sm:px-8">
        <p className="max-w-4xl text-base leading-snug">
          <strong className="font-semibold">{NOT_REGISTERED}</strong> {NOT_ADVICE} Check anything that
          matters against the company&apos;s own filings.
        </p>
        <button
          type="button"
          onClick={closeNotice}
          className="inline-flex h-11 shrink-0 items-center rounded-lg border border-ink px-5 text-base font-semibold outline-none transition-colors hover:bg-ink hover:text-page focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-caution-wash"
        >
          Got it
        </button>
      </div>
    </aside>
  );
}
