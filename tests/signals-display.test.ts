/**
 * What the Recent trading card says when a value is missing.
 *
 * Pins the wording rule without a DOM: status words stay short so the value
 * column never wraps, every missing tone gets one visible sentence saying why,
 * and a reading with no score names what was missing.
 */
import { describe, expect, it } from 'vitest';
import {
  describeSignals,
  TONE_MIN_ARTICLES,
  TONE_MIN_DIRECTIONAL,
  type NewsSummary,
} from '@/components/home/signals-display';
import { MIN_ARTICLES_FOR_TONE, MIN_DIRECTIONAL_FOR_TONE, summariseTone } from '@/lib/sentiment';

const settled = { loading: false, unknownSymbol: false, priceRetrieved: true };
const ok = (over: Partial<NewsSummary>): NewsSummary => ({
  state: 'ok',
  tone: 'positive',
  articleCount: 8,
  ...over,
});

describe('describeSignals', () => {
  it('keeps the client thresholds in step with the server', () => {
    expect(TONE_MIN_ARTICLES).toBe(MIN_ARTICLES_FOR_TONE);
    expect(TONE_MIN_DIRECTIONAL).toBe(MIN_DIRECTIONAL_FOR_TONE);
  });

  it('shows a called tone as a figure, with no note', () => {
    const d = describeSignals({ ...settled, news: ok({ tone: 'negative' }) });
    expect(d.tone).toEqual({ text: 'Negative', status: false });
    expect(d.articles).toEqual({ text: '8', status: false });
    expect(d.newsNote).toBeNull();
  });

  it('explains a tone left uncalled for too few articles, under the rows', () => {
    const tone = summariseTone([0.5, 0, -0.2, 0], 4);
    expect(tone.tone).toBe('unknown');
    const d = describeSignals({ ...settled, news: ok({ tone: tone.tone, articleCount: 4 }) });
    expect(d.tone).toEqual({ text: 'Too few to call', status: true });
    expect(d.articles.text).toBe('4');
    expect(d.newsNote).toContain('Only 4 headlines matched this company');
    expect(d.newsNote).toContain(`at least ${MIN_ARTICLES_FOR_TONE}`);
    expect(d.newsNote).toContain('leaves it out');
  });

  it('uses the singular for one headline', () => {
    const d = describeSignals({ ...settled, news: ok({ tone: 'unknown', articleCount: 1 }) });
    expect(d.newsNote).toContain('Only 1 headline matched');
  });

  it('does not show a thin neutral as "Neutral", because the reading leaves it out', () => {
    const d = describeSignals({
      ...settled,
      news: ok({ tone: 'neutral', toneThin: true, directionalCount: 1 }),
    });
    expect(d.tone).toEqual({ text: 'Too few to call', status: true });
    expect(d.newsNote).toContain('Only 1 of the 8 headlines carried a direction');
    expect(d.newsNote).toContain(`at least ${MIN_DIRECTIONAL_FOR_TONE}`);
  });

  it('tells a source that did not answer apart from one that found nothing', () => {
    const down = describeSignals({ ...settled, news: { state: 'unavailable', tone: 'unknown', articleCount: 0 } });
    expect(down.tone).toEqual({ text: 'Not retrieved', status: true });
    expect(down.articles.text).toBe('—');
    expect(down.newsNote).toContain('did not answer');

    const empty = describeSignals({ ...settled, news: { state: 'empty', tone: 'unknown', articleCount: 0 } });
    expect(empty.tone).toEqual({ text: 'None found', status: true });
    expect(empty.articles.text).toBe('0');
    expect(empty.newsNote).toContain('answered but had no headlines');
  });

  it('says nothing about news for a ticker outside the covered list', () => {
    // The page passes an "unavailable" summary for an uncovered ticker; the card
    // must not call that a failed retrieval.
    const d = describeSignals({
      ...settled,
      unknownSymbol: true,
      priceRetrieved: false,
      news: { state: 'unavailable', tone: 'unknown', articleCount: 0 },
    });
    expect(d.tone).toEqual({ text: 'Not requested', status: true });
    expect(d.articles.text).toBe('—');
    expect(d.newsNote).toBeNull();
    expect(d.notScoredReason).toBe('Nothing was looked up for this ticker.');
  });

  it('names both missing halves when the reading has no score', () => {
    expect(
      describeSignals({ ...settled, priceRetrieved: false, news: ok({ tone: 'unknown', articleCount: 4 }) })
        .notScoredReason
    ).toBe('No price was retrieved, and there were too few headlines to call a tone.');
    expect(
      describeSignals({ ...settled, priceRetrieved: false, news: { state: 'unavailable', tone: 'unknown', articleCount: 0 } })
        .notScoredReason
    ).toBe('No price was retrieved, and the news source did not answer.');
    expect(
      describeSignals({ ...settled, news: { state: 'empty', tone: 'unknown', articleCount: 0 } }).notScoredReason
    ).toBe('The price came without its 12-month range or recent moves, and no headlines were found.');
  });

  it('keeps every status word short enough not to wrap', () => {
    const cases: Parameters<typeof describeSignals>[0][] = [
      { ...settled, news: null },
      { ...settled, loading: true, news: null },
      { ...settled, unknownSymbol: true, news: null },
      { ...settled, news: { state: 'empty', tone: 'unknown', articleCount: 0 } },
      { ...settled, news: ok({ tone: 'unknown', articleCount: 3 }) },
      { ...settled, news: ok({ tone: 'neutral', toneThin: true, directionalCount: 0 }) },
    ];
    for (const input of cases) {
      const d = describeSignals(input);
      expect(d.tone.status).toBe(true);
      expect(d.tone.text.length).toBeLessThanOrEqual(15);
    }
  });
});
