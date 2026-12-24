import { unstable_cache } from 'next/cache';

/** Thrown to keep a reading out of the cache, which stores whatever is returned. */
class NotForKeeping<T> extends Error {
  constructor(readonly reading: T) {
    super('This reading is incomplete, so it is not shared.');
  }
}

/**
 * One reading, shared by every server.
 *
 * The memory cache belongs to one server, and on Vercel servers come and go. So
 * each new one asked the provider again for something another had just read,
 * while the visitor waited. Next's own cache is common to all of them, and
 * outlives them.
 *
 * After `seconds` the stored reading is still answered at once, and a new one is
 * fetched behind it. A failed fetch leaves the stored reading in place. A
 * reading that `worthKeeping` turns down is answered but not stored.
 */
export function sharedAcrossServers<A extends unknown[], T>(
  /** Raise the version in the name when the shape of a reading changes. */
  name: string,
  seconds: number,
  read: (...args: A) => Promise<T>,
  worthKeeping: (reading: T) => boolean
): (...args: A) => Promise<T> {
  const shared = unstable_cache(
    async (...args: A) => {
      const reading = await read(...args);
      if (!worthKeeping(reading)) throw new NotForKeeping(reading);
      return reading;
    },
    [name],
    { revalidate: seconds }
  );

  return async (...args) => {
    try {
      return await shared(...args);
    } catch (error) {
      if (error instanceof NotForKeeping) return error.reading as T;
      // Outside a running Next server (tests, scripts) there is no shared cache.
      if (error instanceof Error && error.message.includes('incrementalCache missing')) return read(...args);
      throw error;
    }
  };
}
