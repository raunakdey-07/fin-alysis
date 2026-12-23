/**
 * The tokeniser the tone model was trained with: BERT's uncased WordPiece.
 *
 * Written out here because the packages that provide it bring a second model
 * runtime with them. Its output matched the original on all 26,415 headlines
 * it was compared on; tests/tone-model.test.ts keeps a few of those.
 */
const CLS = '[CLS]';
const SEP = '[SEP]';
const UNK = '[UNK]';
const MASK = '[MASK]';

const MAX_WORD_LENGTH = 100;

const isCjk = (code: number) =>
  (code >= 0x4e00 && code <= 0x9fff) ||
  (code >= 0x3400 && code <= 0x4dbf) ||
  (code >= 0xf900 && code <= 0xfaff) ||
  (code >= 0x20000 && code <= 0x2ceaf);

/** BERT counts every ASCII symbol as punctuation, "$" and "+" included. */
const PUNCTUATION = /[!-/:-@[-`{-~]|\p{P}/u;

function words(text: string): string[] {
  let spaced = '';
  for (const char of text.toLowerCase().normalize('NFD')) {
    if (/\p{Mn}/u.test(char)) continue;
    if (/\s/u.test(char)) spaced += ' ';
    else if (/\p{C}/u.test(char) || char === '\ufffd') continue;
    else if (PUNCTUATION.test(char) || isCjk(char.codePointAt(0)!)) spaced += ` ${char} `;
    else spaced += char;
  }
  return spaced.split(' ').filter(Boolean);
}

export class WordPiece {
  private readonly ids: Map<string, number>;

  /** `vocab` is one token per line; the line number is the token's id. */
  constructor(vocab: string) {
    this.ids = new Map(vocab.trimEnd().split('\n').map((token, id) => [token, id]));
    for (const token of [CLS, SEP, UNK, MASK]) {
      if (!this.ids.has(token)) throw new Error(`Vocabulary has no ${token} token`);
    }
  }

  private pieces(word: string): number[] {
    const unknown = [this.ids.get(UNK)!];
    const chars = [...word];
    if (chars.length > MAX_WORD_LENGTH) return unknown;
    const found: number[] = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length;
      let id: number | undefined;
      while (end > start) {
        id = this.ids.get((start > 0 ? '##' : '') + chars.slice(start, end).join(''));
        if (id !== undefined) break;
        end -= 1;
      }
      if (id === undefined) return unknown;
      found.push(id);
      start = end;
    }
    return found;
  }

  /** Token ids for one text, cut to `maxLength` with the end marker kept. */
  encode(text: string, maxLength: number): number[] {
    const body: number[] = [];
    text.split(MASK).forEach((part, index) => {
      if (index > 0) body.push(this.ids.get(MASK)!);
      for (const word of words(part)) body.push(...this.pieces(word));
    });
    return [this.ids.get(CLS)!, ...body.slice(0, maxLength - 2), this.ids.get(SEP)!];
  }
}
