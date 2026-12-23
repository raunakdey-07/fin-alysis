/**
 * Turns a headline into what the tone model reads.
 *
 * The training script calls these same functions, so the model is never trained
 * on one reading of a headline and run on another.
 */

/** Stands for the company the reader is looking at. BERT's own mask token. */
export const COMPANY_TOKEN = '[MASK]';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replaces the company's name, so a headline is read for that company: "ITC
 * gains as Godfrey Phillips falls" is good news for one and bad for the other.
 * It also stops the model learning that some companies are "good".
 */
export function maskCompany(headline: string, names: readonly string[]): string {
  const known = [...new Set(names.map((name) => name.trim()).filter((name) => name.length >= 2))].sort(
    (a, b) => b.length - a.length
  );
  for (const name of known) {
    const phrase = name.split(/\s+/).map(escapeRegExp).join('\\s+');
    const pattern = new RegExp(`(?<![A-Za-z0-9&])${phrase}(?![A-Za-z0-9&])`, 'gi');
    const masked = headline.replace(pattern, COMPANY_TOKEN);
    if (masked !== headline) return masked;
  }
  return headline;
}
