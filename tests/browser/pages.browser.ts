import AxeBuilder from '@axe-core/playwright';
import { expect, open, REFUSED, searchBox, test } from './page';

const COMPANY = '/?symbol=TATASTEEL.NS';
/** In the stand-in for Yahoo Finance, every second share rises. The words differ while it trades. */
const MARKET = /^The\sNifty\s50\s(split\sevenly|is\sevenly\ssplit)/;

test('the front page shows the market', async ({ page }) => {
  await open(page, '/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(MARKET);
  await expect(page.getByText('25,100').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Kalinganagar furnace/ })).toBeVisible();
});

test('a company page shows its price, figures and headlines', async ({ page }) => {
  await open(page, COMPANY);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tata Steel');
  await expect(page.getByText('₹160').first()).toBeVisible();
  // The P/E on the stand-in for Screener.in.
  await expect(page.getByText('41.3').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Rotterdam hydrogen pact/ })).toBeVisible();
});

test('Back returns to the market, and Forward to the company', async ({ page }) => {
  await open(page, '/');
  await searchBox(page).fill('infosys');
  await searchBox(page).press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Infosys');

  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(MARKET);
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Infosys');
});

test('the SEBI notice is there on the first visit only', async ({ page }) => {
  const notice = page.getByRole('complementary', { name: 'Important' });
  await open(page, '/');
  await expect(notice).toContainText('not registered with SEBI');
  await page.reload();
  await expect(notice).toBeHidden();
  await expect(page.getByRole('contentinfo')).toContainText('not registered with SEBI');
});

for (const [name, address] of [
  ['the front page', '/'],
  ['a company page', COMPANY],
]) {
  test(`${name} still works when every source refuses`, async ({ page }) => {
    await open(page, REFUSED + address);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(searchBox(page)).toBeEnabled();
    // The page says what is missing. It never shows a number it does not have.
    await expect(page.getByText(/could not|unavailable|not available/i).first()).toBeVisible();
    await expect(page.getByText(/NaN|undefined|null|Infinity/)).toHaveCount(0);
  });

  test(`${name} has no accessibility faults that axe can find`, async ({ page }) => {
    await open(page, address);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].target}`)).toEqual([]);
  });
}
