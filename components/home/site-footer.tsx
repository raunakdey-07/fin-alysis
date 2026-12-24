import { GitFork } from "lucide-react";
import { MethodologyDialog } from "@/components/methodology-dialog";
import { NOT_ADVICE, NOT_REGISTERED } from "@/components/notice-text";
import { REPO_LINKS, REPO_URL } from "@/lib/project";

const FOOT_LINK =
  "inline-flex h-11 items-center text-base font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-field-ink rounded";

/** The invitation to check the work, which is what being open source is for here. */
export function OpenSourceBand() {
  return (
    <section aria-labelledby="open-source-heading" className="bg-field text-field-ink">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-x-16 gap-y-6 px-5 py-14 sm:px-8 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="max-w-2xl">
          <h2 id="open-source-heading" className="type-section">
            The arithmetic is open, so check it
          </h2>
          <p className="mt-3 text-base leading-relaxed text-field-quiet">
            Fin-alysis is open source under the MIT licence. If a score looks wrong to you, read the
            function that made it.
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-6">
            <li>
              <a href={REPO_LINKS.scoring} target="_blank" rel="noreferrer noopener" className={FOOT_LINK}>
                Read the scoring code
              </a>
            </li>
            <li>
              <a href={REPO_LINKS.issues} target="_blank" rel="noreferrer noopener" className={FOOT_LINK}>
                See the open issues
              </a>
            </li>
            <li>
              <a href={REPO_LINKS.contributing} target="_blank" rel="noreferrer noopener" className={FOOT_LINK}>
                Contribute
              </a>
            </li>
          </ul>
        </div>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex h-12 items-center justify-center gap-2.5 rounded-lg bg-field-ink px-6 text-base font-semibold text-field outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-field-ink focus-visible:ring-offset-2 focus-visible:ring-offset-field"
        >
          <GitFork className="h-5 w-5" aria-hidden="true" />
          View on GitHub
        </a>
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-6xl px-5 py-10 text-sm leading-relaxed text-ink-quiet sm:px-8">
      <p className="max-w-3xl">
        {NOT_REGISTERED} {NOT_ADVICE} Prices come from
        Yahoo Finance, the Sensex&apos;s official close from BSE, company figures from Screener.in, and
        headlines from Google News. Any of it may be delayed, incomplete or wrong.
      </p>
      <MethodologyDialog />
    </footer>
  );
}
