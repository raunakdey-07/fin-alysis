import { describe, expect, it } from 'vitest';
import { EXPLANATIONS } from '@/lib/education';

/** They had grown to 1,061 words on one company page, more than the page itself. */
describe.each(Object.entries(EXPLANATIONS))('the "?" for %s', (_key, { name, meaning, caution }) => {
  it('is short enough to be read', () => {
    expect(`${meaning} ${caution}`.split(/\s+/).length).toBeLessThanOrEqual(50);
  });
  it('is in full sentences and does not open by repeating its title', () => {
    expect(meaning).toMatch(/^[A-Z].*\.$/);
    expect(caution).toMatch(/^[A-Z].*\.$/);
    expect(meaning.toLowerCase().startsWith(name.toLowerCase())).toBe(false);
  });
});
