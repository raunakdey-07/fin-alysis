import { test as base, expect, type Page } from '@playwright/test';

export { expect };

/** The server whose sources all refuse. The other one is the default. */
export const REFUSED = 'http://127.0.0.1:3602';

let readers = 0;

/**
 * Every test is a reader of their own, with their own request limit, and fails if
 * the page throws an error or its content is wider than the screen.
 */
export const test = base.extend({
  page: async ({ page }, runTest, { workerIndex }) => {
    readers += 1;
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.${workerIndex % 250}.${(readers % 250) + 1}` });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await runTest(page);

    expect(errors, 'errors thrown by the page').toEqual([]);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sideways, 'pixels the page scrolls sideways').toBeLessThanOrEqual(0);
  },
});

/** Opens a page and waits until it answers to clicks. */
export async function open(page: Page, address: string) {
  await page.goto(address);
  await page.waitForLoadState('networkidle');
}

export const searchBox = (page: Page) => page.getByRole('combobox', { name: 'Search by ticker or company name' });
export const suggestions = (page: Page) => page.getByRole('listbox', { name: 'Stock suggestions' });
