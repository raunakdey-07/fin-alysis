import type { ToneMethod } from "@/lib/sentiment";
import type { NewsItem, Provenance } from "@/types";
import { formatExchangeDateTime, formatRelativeTime } from "@/lib/format";

/**
 * How one headline's wording was read.
 *
 * The tone is a count of these, so they are shown on the headlines themselves:
 * a reader can disagree with one, which is not possible with a total.
 */
function HeadlineTone({ score }: { score: number | undefined }) {
  if (!score) return null;
  return (
    <span className={score > 0 ? "text-accent-ink" : "text-caution-ink"}>
      {score > 0 ? "Reads positive" : "Reads negative"}
    </span>
  );
}

/**
 * The headlines themselves, and where they came from.
 *
 * It distinguishes an empty result from a failed one, so neither claims a
 * retrieval that did not happen.
 */
export function NewsSection({
  items,
  provenance,
  loading,
  state,
  unknownSymbol,
  toneMethod,
  about = "company",
}: {
  items: NewsItem[];
  provenance: Provenance | null;
  loading: boolean;
  state: "loading" | "unavailable" | "empty" | "ok";
  unknownSymbol: boolean;
  /** What read the headlines. Said out loud when it is the stand-in. */
  toneMethod: ToneMethod | undefined;
  about?: "company" | "market";
}) {
  const articles = items.filter((item) => !item.synthetic);

  if (loading) {
    return (
      <p className="text-base text-ink-quiet" role="status">
        Looking for recent coverage…
      </p>
    );
  }

  if (articles.length === 0) {
    return (
      <div>
        <h3 className="text-lg font-semibold">Headlines</h3>
        <p className="mt-2 max-w-xl text-base leading-relaxed text-ink-soft">
          {unknownSymbol
            ? "No headlines were requested, because this ticker is outside the covered list."
            : state === "unavailable"
              ? "The news source did not answer, so no headlines could be retrieved."
              : `No articles were retrieved ${about === "company" ? "for this company" : "about the market"}.`}
          {unknownSymbol ? "" : " The sources below still work."}
        </p>
      </div>
    );
  }

  return (
    <div>
      <h3 className="text-lg font-semibold">Headlines</h3>
      <ul className="mt-2 divide-y divide-line">
        {articles.map((item) => (
          <li key={item.id}>
            <a
              href={item.link}
              target="_blank"
              rel="noreferrer noopener"
              className="group block rounded py-3.5 outline-none focus-visible:ring-2 focus-visible:ring-ink"
            >
              <span className="block text-base leading-snug group-hover:underline group-hover:underline-offset-4">
                {item.title}
              </span>
              <span className="mt-1 flex flex-wrap gap-x-4 text-sm text-ink-quiet">
                <span>{item.source}</span>
                <time dateTime={item.pubDate}>
                  {formatRelativeTime(item.pubDate)}
                  <span className="sr-only">, published {formatExchangeDateTime(item.pubDate)}</span>
                </time>
                <HeadlineTone score={item.sentimentScore} />
              </span>
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm leading-relaxed text-ink-quiet">
        From {provenance?.source ?? "Google News RSS"}
        {provenance?.lastUpdated ? `, ${formatExchangeDateTime(provenance.lastUpdated)}` : ""}.{" "}
        {toneMethod === "word-list"
          ? "“Reads positive” counts words here, because the language model did not load."
          : "“Reads positive” is a small language model’s reading of the headline alone."}{" "}
        It can be wrong, and it is not an opinion.
      </p>
    </div>
  );
}
