import { afterEach, describe, expect, it, vi } from 'vitest';
import { withProviderSlot } from '@/lib/fundamentals';

describe('withProviderSlot', () => {
  it('never runs more than two provider requests at once, and runs them all', async () => {
    let inFlight = 0;
    let peak = 0;
    let completed = 0;

    const task = async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 400));
      inFlight -= 1;
      completed += 1;
    };

    await Promise.all(Array.from({ length: 5 }, () => withProviderSlot(task)));

    expect(peak).toBe(2);
    expect(completed).toBe(5);
  }, 15_000);

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not stall when the clock steps backwards', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    await withProviderSlot(async () => 'first');

    // Ten days back: the last start now looks ten days in the future.
    vi.setSystemTime(new Date('2029-12-22T00:00:00Z'));
    const started = performance.now();
    await expect(withProviderSlot(async () => 'second')).resolves.toBe('second');
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it('releases the slot when a task throws', async () => {
    await expect(withProviderSlot(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(withProviderSlot(async () => 'ok')).resolves.toBe('ok');
  });
});
