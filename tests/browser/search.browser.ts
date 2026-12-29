import type { Page } from '@playwright/test';
import { expect, open, searchBox, suggestions, test } from './page';

const search = (page: Page) => page.getByRole('button', { name: 'Search', exact: true });

test.beforeEach(({ page }) => open(page, '/'));

test('lists companies while you type, and opens the one you pick', async ({ page }) => {
  await searchBox(page).fill('tata steel');
  await suggestions(page).getByRole('option', { name: /TATASTEEL/ }).click();

  await expect(page).toHaveURL(/symbol=TATASTEEL/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tata Steel');
  await expect(suggestions(page)).toBeHidden();
});

// These two said "Pick one from the list" with no list on the screen (#162).
test('opens the list when Enter comes before the list does', async ({ page }) => {
  await searchBox(page).fill('tata');
  await searchBox(page).press('Enter');

  await expect(suggestions(page)).toBeVisible();
  await expect(page.getByText('Several companies match "tata"').first()).toBeVisible();
  // Longer than the pause before a lookup, and than the one after losing focus.
  await page.waitForTimeout(600);
  await expect(suggestions(page)).toBeVisible();
  await expect(page.getByText('Searching…')).toBeHidden();
});

test('opens the list when the Search button is pressed', async ({ page }) => {
  await searchBox(page).fill('tata');
  await search(page).click();

  await expect(suggestions(page)).toBeVisible();
  await page.waitForTimeout(600);
  await expect(suggestions(page)).toBeVisible();
});

test('asks before opening the only near match', async ({ page }) => {
  // Answered here, because which names are one letter apart changes with NSE's list.
  await page.route('**/api/nse/search?**', (route) =>
    route.fulfill({
      json: {
        success: true,
        errorCode: 'MULTIPLE_MATCHES',
        data: [{ symbol: 'APPLCONTNR.NS', displaySymbol: 'APPLCONTNR', name: 'APPL Containers Limited', sector: 'Other', exchange: 'NSE' }],
      },
    })
  );
  await searchBox(page).fill('apple');
  await searchBox(page).press('Enter');

  await expect(page.getByText('Did you mean this company?').first()).toBeVisible();
  await expect(page).not.toHaveURL(/symbol=/);
});

test('opens a clear match with Enter', async ({ page }) => {
  await searchBox(page).fill('infosys');
  await searchBox(page).press('Enter');
  await expect(page).toHaveURL(/symbol=INFY/);
});

test('says so when nothing matches', async ({ page }) => {
  await searchBox(page).fill('zzzzqqqq');
  await expect(page.getByText('No results for "zzzzqqqq"')).toBeVisible();
  await expect(suggestions(page)).toBeHidden();
});
