import { unstable_cache } from 'next/cache';
import type { StockFundamentals } from '@/types';

/**
 * One reading of a company, shared by every server.
 *
 * The memory cache belongs to one server, and on Vercel servers come and go. So
 * each new one read Screener.in again for a company another had just read, two
 * pages for a group, while the visitor waited. Next's own cache is common to all
 * of them, and outlives them.
 *
 * After a day the stored reading is still answered at once, and a new one is
 * fetched behind it. A failed fetch leaves the stored reading in place.
 */
export const SHARED_TTL_S = 24 * 60 * 60;

export interface FundamentalsReading {
  fundamentals: StockFundamentals;
  warnings: string[];
}

/** Thrown to keep a reading out of the cache, which stores whatever is returned. */
class NotForKeeping extends Error {
  constructor(readonly reading: FundamentalsReading) {
    super('This reading is incomplete, so it is not shared.');
  }
}

export function sharedAcrossServers(
  read: (slug: string) => Promise<FundamentalsReading>
): (slug: string) => Promise<FundamentalsReading> {
  const shared = unstable_cache(
    async (slug: string) => {
      const reading = await read(slug);
      // The parent's figures standing in for the group's: try again next time.
      if (reading.warnings.length > 0) throw new NotForKeeping(reading);
      return reading;
    },
    // Raise the version when the shape of a reading changes.
    ['fundamentals_v3'],
    { revalidate: SHARED_TTL_S }
  );

  return async (slug) => {
    try {
      return await shared(slug);
    } catch (error) {
      if (error instanceof NotForKeeping) return error.reading;
      // Outside a running Next server (tests, scripts) there is no shared cache.
      if (error instanceof Error && error.message.includes('incrementalCache missing')) return read(slug);
      throw error;
    }
  };
}
