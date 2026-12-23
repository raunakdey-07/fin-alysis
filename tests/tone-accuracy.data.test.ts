/**
 * How well headlines are read, measured.
 *
 * Runs the app's own code, model and word list, over the test headlines that
 * scripts/tone/prepare.py makes. Not part of `pnpm test`: the headlines are
 * someone else's dataset and are not kept in this repository.
 *
 *   TONE_DATA=/path/to/tone-data.json pnpm run check:tone
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scoreHeadline } from '@/lib/sentiment';
import { readHeadlines } from '@/lib/sentiment/tone-model';

const LABELS = ['negative', 'neutral', 'positive'] as const;
type Label = (typeof LABELS)[number];
interface Row {
  title: string;
  entity: string;
  label: Label;
  split: 'train' | 'dev' | 'test';
}

const toLabel = (score: number): Label => LABELS[Math.sign(score) + 1];

/** Average of the three classes' F1 scores, so a common class cannot hide a weak one. */
function macroF1(truth: Label[], read: Label[]): number {
  const each = LABELS.map((label) => {
    const hits = truth.filter((value, i) => value === label && read[i] === label).length;
    const total = truth.filter((value) => value === label).length + read.filter((value) => value === label).length;
    return total === 0 ? 0 : (2 * hits) / total;
  });
  return each.reduce((sum, value) => sum + value, 0) / each.length;
}

const accuracy = (truth: Label[], read: Label[]) =>
  truth.filter((value, i) => value === read[i]).length / truth.length;

/** Share read as the opposite of what they say: the mistake that misleads. */
const flips = (truth: Label[], read: Label[]) =>
  truth.filter((value, i) => value !== 'neutral' && read[i] !== 'neutral' && value !== read[i]).length / truth.length;

const DATA = process.env.TONE_DATA;

describe.runIf(DATA)('headline tone against human labels', () => {
  it('reads headlines better than the word list, with no more flips', async () => {
    const rows = (JSON.parse(readFileSync(DATA!, 'utf8')) as Row[]).filter((row) => row.split === 'test');
    const truth = rows.map((row) => row.label);
    const words = rows.map((row) => toLabel(scoreHeadline(row.title, { symbol: row.entity, companyName: row.entity })));
    const model: Label[] = [];
    for (const row of rows) {
      const read = await readHeadlines([row.title], [row.entity]);
      expect(read).not.toBeNull();
      model.push(toLabel(read![0]));
    }

    console.table(
      Object.fromEntries(
        [['word list', words] as const, ['model', model] as const].map(([name, read]) => [
          name,
          {
            headlines: rows.length,
            'macro F1': macroF1(truth, read).toFixed(3),
            accuracy: accuracy(truth, read).toFixed(3),
            flips: flips(truth, read).toFixed(3),
          },
        ])
      )
    );
    expect(macroF1(truth, model)).toBeGreaterThan(macroF1(truth, words));
    expect(flips(truth, model)).toBeLessThanOrEqual(flips(truth, words));
  }, 600_000);
});
