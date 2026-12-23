import cache from '@/lib/cache';
import { logDetail } from '@/lib/errors';
import { fetchText } from '@/lib/utils/fetch-with-timeout';

/**
 * The Sensex's official close, from the file BSE publishes after each session.
 *
 * Since August 2026 an auction after the last trade sets the closing price of
 * the largest companies, so an index's close is not its last traded level.
 * Yahoo Finance takes the new number for the Nifty 50 but keeps the old one for
 * the Sensex until the next morning.
 *
 * Only this end-of-day file is read. BSE does not license its live level for
 * open websites, so during the session the level stays Yahoo Finance's, which
 * is about 15 minutes late.
 */
const FILE_URL = 'https://www.bseindia.com/bsedata/Index_Bhavcopy/INDEXSummary_';
const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  Accept: 'text/csv,*/*',
};
/** Short, because the page has a level to show without it. */
const REQUEST_TIMEOUT_MS = 4_000;
/** A published close does not change. */
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
/** Not published yet, or BSE did not answer. */
const MISSING_TTL_MS = 10 * 60 * 1000;

export interface IndexClose {
  close: number;
  previousClose: number;
}

/** The Sensex row of the file, or null when this is not that file. */
export function parseSensexClose(csv: string): IndexClose | null {
  const rows = csv.split(/\r?\n/).map((line) => line.split(',').map((cell) => cell.trim()));
  const header = rows[0];
  const row = rows.find((cells) => cells[header.indexOf('IndexID')] === 'SENSEX');
  const close = Number(row?.[header.indexOf('ClosePrice')]);
  const previousClose = Number(row?.[header.indexOf('PreviousClose')]);
  return close > 0 && previousClose > 0 ? { close, previousClose } : null;
}

/** `sessionMs` is any moment of the session, and names the file by its date in India. */
export async function getSensexClose(sessionMs: number): Promise<IndexClose | null> {
  const [year, month, day] = new Date(sessionMs + 330 * 60_000).toISOString().slice(0, 10).split('-');
  const key = `sensex_close_${year}${month}${day}`;

  const cached = cache.getEntry<IndexClose | null>(key);
  if (cached) return cached.data;

  let found: IndexClose | null = null;
  try {
    const url = `${FILE_URL}${day}${month}${year}.csv`;
    const response = await fetchText(url, { headers: HEADERS }, REQUEST_TIMEOUT_MS);
    if (response.ok) found = parseSensexClose(response.text);
    // Until the file is published, BSE answers 404.
    if (!found && response.status !== 404) throw new Error(`BSE index file error: ${response.status}`);
  } catch (error) {
    console.warn(logDetail('market', error));
  }
  cache.set(key, found, found ? FOUND_TTL_MS : MISSING_TTL_MS);
  return found;
}
