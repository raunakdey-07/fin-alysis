// Reads [{ title, entity }] on stdin and prints the masked headlines.
// Needs Node 22.18 or later, which runs TypeScript files without a build.
import { readFileSync } from 'node:fs';
import { maskCompany } from '../../lib/sentiment/tone-text.ts';

const pairs = JSON.parse(readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(pairs.map(({ title, entity }) => maskCompany(title, [entity]))));
