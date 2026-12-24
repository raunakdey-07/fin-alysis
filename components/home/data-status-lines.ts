/** What the "Data sources" button lists: one line for the price, one for the figures. */
export interface DataSourcesFacts {
  unknownSymbol: boolean;
  priceSource?: string | null;
  /** The price freshness detail, a full sentence, or null when no price was retrieved. */
  priceDetail: string | null;
  figuresSource?: string | null;
  /** "consolidated" or "standalone", when known. */
  basis?: string | null;
  /** The date the company figures describe, already formatted. */
  figuresDate: string | null;
  /** When the company figures were read, already formatted. */
  fetchedOn: string | null;
  loading?: boolean;
}

/** The provider's name without the note some carry: "Screener.in (public company page)". */
const nameOf = (source: string | null | undefined): string | null => {
  const name = source?.replace(/\s*\(.*\)\s*$/, '').trim();
  return name && name !== '—' ? name : null;
};

export function describeDataSources(facts: DataSourcesFacts): string[] {
  if (facts.unknownSymbol) {
    return ['No lookup was made. Fin-alysis only covers the NSE tickers in its own list.'];
  }

  const priceSource = nameOf(facts.priceSource);
  const figures = [
    nameOf(facts.figuresSource),
    facts.basis,
    facts.figuresDate ? `year to ${facts.figuresDate}` : null,
    facts.fetchedOn ? `read ${facts.fetchedOn}` : null,
  ].filter(Boolean);

  return [
    facts.priceDetail
      ? `Price: ${priceSource ? `${priceSource}. ` : ''}${facts.priceDetail}`
      : 'Price: not retrieved.',
    facts.figuresDate || facts.fetchedOn
      ? `Company figures: ${figures.join(', ')}.`
      : `Company figures: ${facts.loading ? 'on their way' : 'not retrieved'}.`,
  ];
}
