import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import { maskCompany } from './tone-text';
import { WordPiece } from './wordpiece';

/**
 * Reads which way each headline points, with a small language model.
 *
 * What it is, how it was trained and how it scored: lib/sentiment/model/README.md.
 *
 * It runs on the server, on the CPU, through WebAssembly. The native runtime is
 * faster but needs a different binary for every platform, and none of them
 * loads in the Alpine container image.
 */

/** Spelled out so the build copies exactly these files beside the server. */
const MODEL_FILE = path.join(process.cwd(), 'lib/sentiment/model/tone.onnx');
const VOCAB_FILE = path.join(process.cwd(), 'lib/sentiment/model/vocab.txt');

/** Longest headline the model was trained on, in tokens. */
const MAX_TOKENS = 48;

/**
 * How much likelier one direction must be than the other before the headline
 * counts as pointing anywhere. Chosen on headlines kept apart from the test.
 */
export const DIRECTION_CUTOFF = 0.55;

/** Order of the model's three outputs. */
const NEGATIVE = 0;
const NEUTRAL = 1;
const POSITIVE = 2;

interface ToneModel {
  session: InferenceSession;
  tokens: WordPiece;
  tensor: (data: BigInt64Array, dims: number[]) => Tensor;
}

async function load(): Promise<ToneModel> {
  const [ort, model, vocab] = await Promise.all([
    import('onnxruntime-web/wasm'),
    readFile(MODEL_FILE),
    readFile(VOCAB_FILE, 'utf8'),
  ]);
  ort.env.wasm.numThreads = 1;
  return {
    session: await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }),
    tokens: new WordPiece(vocab),
    tensor: (data, dims) => new ort.Tensor('int64', data, dims),
  };
}

function warn(error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error);
  console.warn(`[tone-model] ${reason}. Headlines are read by the word list instead.`);
}

let loading: Promise<ToneModel | null> | null = null;

/** Loaded once per server. A failure is logged once and not retried. */
function toneModel(): Promise<ToneModel | null> {
  loading ??= load().catch((error) => {
    warn(error);
    return null;
  });
  return loading;
}

/** Turns the model's three outputs into 1 (positive), -1 (negative) or 0. */
export function directionOf(outputs: ArrayLike<number>): -1 | 0 | 1 {
  const highest = Math.max(outputs[NEGATIVE], outputs[NEUTRAL], outputs[POSITIVE]);
  const weights = [NEGATIVE, NEUTRAL, POSITIVE].map((index) => Math.exp(outputs[index] - highest));
  const total = weights[NEGATIVE] + weights[NEUTRAL] + weights[POSITIVE];
  const lean = (weights[POSITIVE] - weights[NEGATIVE]) / total;
  return lean > DIRECTION_CUTOFF ? 1 : lean < -DIRECTION_CUTOFF ? -1 : 0;
}

/**
 * One direction per headline, or null when the model could not be used, in
 * which case the caller reads the word list instead.
 */
export async function readHeadlines(
  headlines: readonly string[],
  companyNames: readonly string[]
): Promise<(-1 | 0 | 1)[] | null> {
  const model = await toneModel();
  if (!model) return null;

  try {
    const directions: (-1 | 0 | 1)[] = [];
    // One at a time: the quantised weights scale their inputs per batch, so a
    // headline read with others could come out differently than on its own.
    for (const headline of headlines) {
      const ids = model.tokens.encode(maskCompany(headline, companyNames), MAX_TOKENS);
      const dims = [1, ids.length];
      const { logits } = await model.session.run({
        input_ids: model.tensor(BigInt64Array.from(ids, BigInt), dims),
        attention_mask: model.tensor(new BigInt64Array(ids.length).fill(1n), dims),
      });
      directions.push(directionOf(logits.data as Float32Array));
    }
    return directions;
  } catch (error) {
    warn(error);
    return null;
  }
}
