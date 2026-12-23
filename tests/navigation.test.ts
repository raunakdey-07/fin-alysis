/**
 * #58 (tab title, heading, colour of a 0.00% move) and #61 (Back button).
 * #56 is a pointer-event fix; it was checked in a browser and is described in
 * the PR.
 */
import { describe, expect, it } from 'vitest';
import {
  companyDisplayName,
  documentTitle,
  historyMode,
  moveDirection,
  rememberNames,
} from '@/components/home/navigation';

describe('moveDirection', () => {
  it.each([
    [1.25, 'up'],
    [-0.4, 'down'],
    [0, 'flat'],
    [-0, 'flat'],
    // Printed as "0.00%", so flat, not a rise or a fall.
    [0.004, 'flat'],
    [-0.004, 'flat'],
    [0.005, 'up'],
    [-0.006, 'down'],
  ])('%s%% is %s', (percent, direction) => {
    expect(moveDirection(percent)).toBe(direction);
  });

  it('has no direction without a move', () => {
    expect(moveDirection(null)).toBeNull();
    expect(moveDirection(undefined)).toBeNull();
    expect(moveDirection(Number.NaN)).toBeNull();
  });
});

describe('historyMode', () => {
  it('adds an entry for a new company and replaces for the same one', () => {
    expect(historyMode('ITC.NS', 'TCS.NS')).toBe('push');
    expect(historyMode('ITC.NS', 'ITC.NS')).toBe('replace');
    expect(historyMode('itc.ns', 'ITC.NS')).toBe('replace');
  });
});

describe('the company heading and tab title', () => {
  it("falls back to the stock list's name before the ticker", () => {
    expect(companyDisplayName(null, 'ITC Limited', 'ITC.NS')).toBe('ITC Limited');
    expect(companyDisplayName('ITC Ltd', 'ITC Limited', 'ITC.NS')).toBe('ITC Ltd');
    expect(companyDisplayName(null, null, 'XYZNOTLISTED.NS')).toBe('XYZNOTLISTED');
    expect(companyDisplayName('  ', undefined, 'xyznotlisted')).toBe('XYZNOTLISTED');
  });

  it('uses a name already seen on the page until the answer arrives', () => {
    rememberNames([{ symbol: 'HDFCBANK.NS', name: 'HDFC Bank Limited' }]);
    expect(companyDisplayName(null, null, 'HDFCBANK.NS')).toBe('HDFC Bank Limited');
    expect(companyDisplayName(null, 'HDFC Bank Ltd', 'HDFCBANK.NS')).toBe('HDFC Bank Ltd');
  });

  it('names the company in the tab', () => {
    expect(documentTitle('ITC Limited')).toBe('ITC Limited · Fin-alysis');
  });
});
