/**
 * What the browser downloads. The page once pulled in the whole stock list,
 * 540 KB of script, to look up one name (#113). Nothing failed: it only got slow.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function resolveImport(from: string, specifier: string): string | null {
  if (!/^(@\/|\.)/.test(specifier)) return null;
  const base = specifier.startsWith('@/')
    ? path.join(ROOT, specifier.slice(2))
    : path.resolve(path.dirname(from), specifier);
  const found = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find(
    (file) => existsSync(file) && path.extname(file) !== ''
  );
  if (!found) throw new Error(`${specifier} in ${path.relative(ROOT, from)} was not found`);
  return found;
}

/** Every file the page brings with it. `import type` is erased, so it is skipped. */
function filesBehind(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [path.join(ROOT, entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(file, 'utf8');
    const imports = source.matchAll(/^(?:import|export)\s+(?!type\b)(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/gm);
    for (const [, specifier] of imports) {
      const next = resolveImport(file, specifier);
      if (next) queue.push(next);
    }
  }
  return new Set([...seen].map((file) => path.relative(ROOT, file)));
}

describe("the page's own code", () => {
  const files = filesBehind('app/page.tsx');

  it('is followed all the way down', () => {
    expect(files).toContain('components/market/movers.tsx');
    expect(files).toContain('lib/research-links.ts');
  });

  it('does not bring the stock list or any other data file with it', () => {
    expect([...files].filter((file) => file.startsWith('data/'))).toEqual([]);
    expect(files).not.toContain('lib/symbol-resolver.ts');
  });
});
