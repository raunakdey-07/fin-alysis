/**
 * How often the grouping of headlines is wrong, on real ones (#160).
 *
 * The data is 381 headlines about 34 companies, as Google News listed them in
 * November and December 2026, after the site's own filters. Companies and stretches
 * of time were drawn at random. Each headline carries the letter of its story.
 *
 * The rule for the letters: one story is one event.
 * - The shares' move because of an event, and a comment about it, belong to it.
 * - One day's move of the shares is one event. The next day's is another, unless
 *   the headline gives the same cause.
 * - A later step is a story of its own: a report and its denial are two.
 * - A list of several companies is a story of its own.
 * - 25 headlines that tell two stories, or could not be placed, were left out.
 *
 * `use` says which half a company is in: rules were chosen on "choose", and "check"
 * was kept for checking. Do not tune a rule on the mistakes in "check".
 *
 * The words of a headline are in alphabetical order, because the text belongs to
 * its publisher. So a rule may not depend on the order of the words.
 */
import { describe, expect, it } from 'vitest';
import { oneHeadlinePerStory } from '@/lib/sentiment/same-story';
import lists from './fixtures/same-story.json';

function measure(use: string) {
  const count = { sameStory: 0, keptApart: 0, twoStories: 0, joined: 0, shown: 0, repeats: 0, storiesLost: 0 };
  for (const { names, headlines, ...list } of lists) {
    if (list.use !== use) continue;
    const items = headlines.map(({ words, at, story }) => ({ title: words, pubDate: at, story }));

    items.forEach((a, i) =>
      items.slice(i + 1).forEach((b) => {
        const saidSame = oneHeadlinePerStory([a, b], names).length === 1;
        if (a.story === b.story) {
          count.sameStory += 1;
          if (!saidSame) count.keptApart += 1;
        } else {
          count.twoStories += 1;
          if (saidSame) count.joined += 1;
        }
      })
    );

    const shown = oneHeadlinePerStory(items, names).map((item) => item.story);
    count.shown += shown.length;
    count.repeats += shown.length - new Set(shown).size;
    count.storiesLost += new Set(items.map((item) => item.story)).size - new Set(shown).size;
  }
  return count;
}

/**
 * Not targets but the present result. A better rule lowers them: lower the number
 * here too. The first version of the rules is in the comment.
 */
describe.each([
  // First version: 57 repeats among 157 shown, 6 stories lost, 322 kept apart, 24 joined.
  { use: 'choose', pairs: [546, 685], most: { repeats: 20, storiesLost: 5, keptApart: 269, joined: 8 } },
  // First version: 25 repeats among 91 shown, 2 stories lost, 115 kept apart, 15 joined.
  { use: 'check', pairs: [219, 564], most: { repeats: 10, storiesLost: 3, keptApart: 104, joined: 18 } },
])('real headlines, the half to $use', ({ use, pairs, most }) => {
  const count = measure(use);

  it('is the whole half', () => {
    expect([count.sameStory, count.twoStories]).toEqual(pairs);
  });

  it.each([
    ['shows one story twice', 'repeats'],
    ['loses a story to another', 'storiesLost'],
    ['keeps two headlines of one story apart', 'keptApart'],
    ['joins headlines of two stories', 'joined'],
  ] as const)('%s no more often than before', (_, mistake) => {
    expect(count[mistake]).toBeLessThanOrEqual(most[mistake]);
  });
});
