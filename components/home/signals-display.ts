/**
 * What the Recent signals card says when a value is missing, decided without
 * rendering anything.
 *
 * The card used to build these strings inline. Two problems came of that: a
 * long status phrase ("Not enough articles") sat in the value column styled as
 * a figure and wrapped, and the sentence explaining a missing tone lived in a
 * branch that could never run. Keeping the wording here makes every state
 * testable without a DOM and keeps the value column to short words.
 */

/**
 * How far the news request got.
 *
 * `empty` and `unavailable` look identical if you only count articles, and the
 * difference matters: one says the provider answered and had nothing, the other
 * says the provider never answered. Collapsing them claims a retrieval that did
 * not happen.
 */
export type NewsState = 'loading' | 'unavailable' | 'empty' | 'ok';

export type NewsSummary = {
  state: Exclude<NewsState, 'loading'>;
  tone: 'positive' | 'negative' | 'neutral' | 'unknown';
  articleCount: number;
  /** The tone reads neutral because too few headlines carried a direction. */
  toneThin?: boolean;
  /** How many retrieved headlines carried a direction. */
  directionalCount?: number;
};

/**
 * The thresholds `summariseTone` applies on the server. They are repeated here
 * because lib/sentiment is server code; a test keeps the two in step.
 */
export const TONE_MIN_ARTICLES = 5;
export const TONE_MIN_DIRECTIONAL = 3;

/** A value cell. `status` marks a word about the data rather than a figure. */
export interface RowValue {
  text: string;
  status: boolean;
}

export interface SignalsDisplay {
  tone: RowValue;
  articles: RowValue;
  /** One sentence under the rows explaining a missing tone, or null. */
  newsNote: string | null;
  /** Why the reading has no score. Only shown when the score is null. */
  notScoredReason: string;
}

const status = (text: string): RowValue => ({ text, status: true });
const figure = (text: string): RowValue => ({ text, status: false });

type ToneGap = 'not-requested' | 'looking' | 'no-answer' | 'none-found' | 'too-few' | 'thin' | null;

function toneGap(news: NewsSummary | null, loading: boolean, unknownSymbol: boolean): ToneGap {
  if (unknownSymbol) return 'not-requested';
  if (news === null) return loading ? 'looking' : 'no-answer';
  if (news.state === 'unavailable') return 'no-answer';
  if (news.state === 'empty' || news.articleCount === 0) return 'none-found';
  if (news.tone === 'unknown') return 'too-few';
  if (news.toneThin) return 'thin';
  return null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function describeSignals(input: {
  news: NewsSummary | null;
  loading: boolean;
  unknownSymbol: boolean;
  /** A quote was retrieved, whether or not it carried the moves the reading uses. */
  priceRetrieved: boolean;
}): SignalsDisplay {
  const { news, loading, unknownSymbol, priceRetrieved } = input;
  const gap = toneGap(news, loading, unknownSymbol);

  const tone: RowValue =
    gap === 'not-requested'
      ? status('Not requested')
      : gap === 'looking'
        ? status('Looking…')
        : gap === 'no-answer'
          ? status('Not retrieved')
          : gap === 'none-found'
            ? status('None found')
            : gap === 'too-few' || gap === 'thin'
              ? status('Too few to call')
              : figure(news!.tone.charAt(0).toUpperCase() + news!.tone.slice(1));

  const articles: RowValue =
    !unknownSymbol && news?.state === 'ok'
      ? figure(String(news.articleCount))
      : !unknownSymbol && news?.state === 'empty'
        ? figure('0')
        : figure('—');

  const count = news?.articleCount ?? 0;
  const newsNote =
    gap === 'no-answer'
      ? 'The news source did not answer, so there is no tone. That is not a neutral reading.'
      : gap === 'none-found'
        ? 'The news source answered but had no headlines, so there is no tone. That is not a neutral reading.'
        : gap === 'too-few'
          ? `Only ${plural(count, 'headline')} matched this company. A tone needs at least ${TONE_MIN_ARTICLES}, so the score leaves it out.`
          : gap === 'thin'
            ? `Only ${news!.directionalCount ?? 0} of the ${count} headlines carried a direction. A tone needs at least ${TONE_MIN_DIRECTIONAL}, so the score leaves it out.`
            : null;

  // The reading has no score only when no price move and no tone was usable,
  // so the reason names both halves instead of a generic "nothing available".
  const pricePart = priceRetrieved
    ? 'The price came without its 12-month range or recent moves'
    : 'No price was retrieved';
  const newsPart =
    gap === 'none-found'
      ? 'no headlines were found'
      : gap === 'too-few' || gap === 'thin'
        ? 'there were too few headlines to call a tone'
        : 'the news source did not answer';
  const notScoredReason = unknownSymbol
    ? 'Nothing was looked up for this ticker.'
    : `${pricePart}, and ${newsPart}.`;

  return { tone, articles, newsNote: unknownSymbol || loading ? null : newsNote, notScoredReason };
}
