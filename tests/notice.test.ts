/**
 * The notice says what the site is not. It must reach every reader before a
 * number does, without a script, and only on the first visit.
 */
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteFooter } from '@/components/home/site-footer';
import { closeNotice, Notice } from '@/components/notice';
import { NOT_ADVICE, NOT_REGISTERED, NOTICE_ATTRIBUTE, NOTICE_KEY, NOTICE_SCRIPT } from '@/components/notice-text';

function browser(saved: string | null, storage: 'works' | 'blocked' = 'works', prerendering = false) {
  const attributes: Record<string, string> = {};
  const store = new Map(saved ? [[NOTICE_KEY, saved]] : []);
  const focus = vi.fn();
  const check = () => {
    if (storage === 'blocked') throw new Error('storage disabled');
  };
  const localStorage = {
    getItem: (key: string) => (check(), store.get(key) ?? null),
    setItem: (key: string, value: string) => (check(), void store.set(key, value)),
  };
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('window', { localStorage });
  let shown = () => {};
  vi.stubGlobal('document', {
    prerendering,
    addEventListener: (event: string, run: () => void) => {
      if (event === 'prerenderingchange') shown = run;
    },
    documentElement: { setAttribute: (name: string, value: string) => (attributes[name] = value) },
    getElementById: (id: string) => (id === 'main' ? { focus } : null),
  });
  return { hidden: () => NOTICE_ATTRIBUTE in attributes, store, focus, show: () => shown() };
}
const openPage = () => new Function(NOTICE_SCRIPT)();
afterEach(() => vi.unstubAllGlobals());

describe('the notice', () => {
  it('is in the page the server sends, with nothing to accept first', () => {
    const html = renderToStaticMarkup(createElement(Notice));
    expect(html).toContain(NOT_REGISTERED);
    expect(html).toContain(NOT_ADVICE);
    expect(html).not.toContain('role="dialog"');
  });
  it('says the same in the footer, which cannot be closed', () => {
    const html = renderToStaticMarkup(createElement(SiteFooter));
    expect(html).toContain(NOT_REGISTERED);
    expect(html).toContain(NOT_ADVICE);
  });
  it('is shown to a new reader, and to one who only accepted the old pop-up', () => {
    const page = browser(null);
    page.store.set('finalysis_disclaimer_accepted', '2026-12-01');
    openPage();
    expect(page.hidden()).toBe(false);
  });
  it('is there on the first visit only, even if it was never closed', () => {
    const first = browser(null);
    openPage();
    expect(first.hidden()).toBe(false);
    const second = browser(first.store.get(NOTICE_KEY) ?? null);
    openPage();
    expect(second.hidden()).toBe(true);
  });
  it('does not count a page the browser loaded ahead and has not shown', () => {
    const page = browser(null, 'works', true);
    openPage();
    expect(page.store.has(NOTICE_KEY)).toBe(false);
    page.show();
    expect(page.store.has(NOTICE_KEY)).toBe(true);
  });
  it('closes at once, and hands the focus to the page', () => {
    const page = browser(null);
    closeNotice();
    expect(page.hidden()).toBe(true);
    expect(page.focus).toHaveBeenCalled();
  });
  it('is shown, and can be closed for this visit, when storage is blocked', () => {
    const page = browser(null, 'blocked');
    expect(openPage).not.toThrow();
    expect(page.hidden()).toBe(false);
    closeNotice();
    expect(page.hidden()).toBe(true);
  });
  it('is hidden by the attribute the script sets', () => {
    expect(readFileSync('app/globals.css', 'utf8')).toMatch(
      new RegExp(`html\\[${NOTICE_ATTRIBUTE}\\] \\[data-notice\\] \\{\\s*display: none;`)
    );
  });
});
