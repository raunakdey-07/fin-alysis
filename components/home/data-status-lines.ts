/**
 * The "For this page" text behind the data-sources "?".
 *
 * One paragraph, one sentence per fact, rather than a label and a value as
 * separate bullets. Each fact is its own sentence, so each starts with a
 * capital: joined as they were written, the paragraph read "… 15:28 IST.
 * consolidated company figures … sources: Yahoo Finance …".
 */
export interface DataSourcesFacts {
  unknownSymbol: boolean;
  /** The price freshness detail, or null when no price was retrieved. */
  priceDetail: string | null;
  /** "consolidated" or "standalone", when known. */
  basis?: string | null;
  /** The date the company figures describe, already formatted. */
  figuresDate: string | null;
  /** When the company figures were read, already formatted. */
  fetchedOn: string | null;
  sources: string[];
  /** The confidence message for the price, as a sentence. */
  confidence: string;
  priceHeldFor?: string | null;
  figuresHeldFor?: string | null;
}

const withoutFullStop = (text: string) => text.replace(/\.\s*$/, '');

/** Starts a fact with a capital, leaving the rest as written. */
export function asSentence(fact: string): string {
  return fact.charAt(0).toUpperCase() + fact.slice(1);
}

export function describeDataSources(facts: DataSourcesFacts): string {
  if (facts.unknownSymbol) {
    return 'No lookup was made. Fin-alysis only covers the NSE tickers in its own list.';
  }

  const lines = [
    facts.priceDetail ? `Price: ${withoutFullStop(facts.priceDetail)}` : 'Price: not retrieved',
    facts.figuresDate
      ? `${facts.basis ? `${facts.basis} ` : ''}company figures for the year to ${facts.figuresDate}${
          facts.fetchedOn ? `, read ${facts.fetchedOn}` : ''
        }`
      : 'company figures: not retrieved',
    `sources: ${facts.sources.length > 0 ? facts.sources.join(' and ') : 'none asked for'}`,
    `confidence: ${withoutFullStop(facts.confidence).toLowerCase()}`,
    `held for price ${facts.priceHeldFor ?? '—'}, company figures ${facts.figuresHeldFor ?? '—'}`,
  ];

  return `${lines.map(asSentence).join('. ')}.`;
}
