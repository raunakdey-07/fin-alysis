"use client";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogTitle,
  DialogTrigger,
} from "@radix-ui/react-dialog";
import { NOT_ADVICE, NOT_REGISTERED } from "@/components/notice-text";

function Sources() {
  return (
    <ul className="space-y-1.5">
      <li>
        <strong className="font-medium text-ink">Prices</strong> are read from Yahoo Finance
        and carry the exchange timestamp. The Sensex&apos;s official close comes from BSE. When a
        live price is unavailable, Fin-alysis says so and shows an older close rather than
        presenting it as current.
      </li>
      <li>
        <strong className="font-medium text-ink">Company figures</strong> are read from a
        public Screener.in company page. Any figure the page does not publish is left blank. It is
        never replaced with an estimate or a zero.
      </li>
      <li>
        <strong className="font-medium text-ink">Headlines</strong> come from Google News RSS.
        They are written by newsrooms, not by Fin-alysis.
      </li>
      <li>
        <strong className="font-medium text-ink">The stock list</strong> is a checked-in
        dataset of NSE tickers. Coverage is limited to that list and to what each provider publishes
        for a given company.
      </li>
    </ul>
  );
}

function Method() {
  return (
    <>
      <p>
        Business quality and valuation each start from a neutral 50 and adjust it for published
        figures: return on equity, return on capital employed, dividend yield, P/E, and P/B. Each is
        compared against ranges for the company&apos;s sector.
      </p>
      <p className="mt-1.5">
        A figure that was not published contributes nothing and is named as missing. If no figure a
        score needs was published, Fin-alysis shows no score at all rather than a neutral one.
      </p>
    </>
  );
}

function Limits() {
  return (
    <p>
      The scores do not measure management quality, competitive advantage, accounting quality,
      growth, or future returns. They are not probabilities, expected returns, or targets, and they
      are not a judgement about whether a company is a good investment.
    </p>
  );
}

/** Without this the page behind stayed at full strength and competed with the dialog. */
const OVERLAY = "fixed inset-0 z-50 bg-black/60";

const PANEL = "max-h-[85vh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-line bg-surface p-6 text-ink-soft shadow-2xl sm:p-8";

/** The full reference, available on demand from the footer. */
export function MethodologyDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex h-11 items-center rounded text-base font-medium text-ink underline underline-offset-4 outline-none hover:text-accent-ink focus-visible:ring-2 focus-visible:ring-ink"
        >
          Sources, method, and limits
        </button>
      </DialogTrigger>

      <DialogOverlay className={OVERLAY} />
      <DialogContent
        aria-modal="true"
        className={`fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 ${PANEL}`}
      >
        <DialogTitle className="type-section text-ink">
          Sources, method, and limits
        </DialogTitle>

        <div className="mt-4 space-y-5 text-base leading-relaxed text-ink-soft">
          <DialogDescription>
            {NOT_REGISTERED} {NOT_ADVICE} It is not a substitute for a registered adviser.
          </DialogDescription>

          <div>
            <h3 className="mb-1.5 font-medium text-ink">Where the numbers come from</h3>
            <Sources />
          </div>

          <div>
            <h3 className="mb-1.5 font-medium text-ink">How the scores work</h3>
            <Method />
          </div>

          <div>
            <h3 className="mb-1.5 font-medium text-ink">What the scores do not do</h3>
            <Limits />
          </div>
        </div>

        <DialogClose asChild>
          <button
            type="button"
            className="mt-6 w-full rounded-lg border border-line-strong py-2.5 text-base font-medium text-ink outline-none transition-colors hover:bg-sunk focus-visible:ring-2 focus-visible:ring-ink"
          >
            Close
          </button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
