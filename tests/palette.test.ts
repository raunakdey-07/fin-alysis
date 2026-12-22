/** The palette stays readable, and stays the only source of colour. */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync('app/globals.css', 'utf8');
const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
const theme = Object.fromEntries(
  [...root.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((match) => [match[1], match[2]])
);

function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, b2] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('the palette', () => {
  it.each(['ink', 'ink-soft', 'ink-quiet', 'accent-ink', 'caution-ink'])(
    '%s clears 4.5:1 on every ground text sits on',
    (ink) => {
      for (const ground of ['page', 'surface', 'sunk', 'accent-wash', 'caution-wash']) {
        expect(contrast(theme[ink], theme[ground]), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  );

  it.each(['accent-wash', 'accent-wash-strong', 'caution-wash', 'caution-wash-strong'])(
    'the points printed on %s are readable',
    (wash) => expect(contrast(theme['ink-soft'], theme[wash])).toBeGreaterThanOrEqual(4.5)
  );

  it.each(['field-ink', 'field-quiet', 'field-up', 'field-down'])('%s is readable on the field', (ink) => {
    expect(contrast(theme[ink], theme.field)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme[ink], theme['field-raised'])).toBeGreaterThanOrEqual(4.5);
  });
});

describe('components', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]
    );

  it('name no Tailwind colour directly, so a palette change reaches every part', () => {
    const direct =
      /\b(?:bg|text|border|ring|divide|fill|stroke|decoration|outline)-(?:white|stone|gray|zinc|slate|neutral|teal|amber|red|green)\b/;
    const offenders = ['app/page.tsx', ...files('components')]
      .filter((file) => file.endsWith('.tsx'))
      .filter((file) => direct.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
