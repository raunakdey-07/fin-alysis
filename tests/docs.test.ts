/** The scoring page states every point. It has to stay true when the code changes. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FAVOURABLE_FROM, inferSectorProfile, MIXED_FROM } from '@/lib/metrics';
import { figureScales } from '@/lib/metrics/scales';

const page = readFileSync('docs/scoring.md', 'utf8');
const { profile } = inferSectorProfile(null);

describe('docs/scoring.md', () => {
  it.each(figureScales(profile).map((scale) => [scale.label, scale] as const))('gives the points for %s', (label, scale) => {
    const row = page.split('\n').find((line) => line.startsWith(`| ${label} |`))!;
    const stated = (row.match(/[+−]\d+|\b0\b/g) ?? []).map((text) => Number(text.replace('−', '-')));
    expect([...new Set(stated)].sort((a, b) => a - b)).toEqual(
      [...new Set(scale.zones.map((zone) => zone.delta))].sort((a, b) => a - b)
    );
  });
  it('gives the lines between the readings', () => {
    expect(page).toContain(`${FAVOURABLE_FROM} or more is Favourable, ${MIXED_FROM} to ${FAVOURABLE_FROM - 1}`);
  });
});
