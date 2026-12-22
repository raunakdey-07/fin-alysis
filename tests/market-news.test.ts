import { describe, expect, it } from 'vitest';
import { pickMarketHeadlines } from '@/lib/sentiment';
import type { NewsItem } from '@/types';

const item = (title: string, source: string): NewsItem => ({ id: title, title, source, link: 'https://example.com', pubDate: '2026-12-22T10:00:00Z' });
const titles = (items: NewsItem[]) => items.map((entry) => entry.title);

describe('market headlines', () => {
  it('leaves out trading tips and calendar filler', () => {
    const news = [
      item('Nifty Prediction Today – December 22, 2026: Go short on a break below it', 'BusinessLine'),
      item('Trade Setup For Dec 22: Check Key Levels', 'NDTV Profit'),
      item('Nifty prediction for tomorrow: should you go long or short?', 'Livemint'),
      item('Bank Holidays January 2027: Will banks be closed?', 'Moneycontrol.com'),
      item('Rupee logs worst drop in nearly three weeks', 'Reuters'),
    ];
    expect(titles(pickMarketHeadlines(news).read)).toEqual(['Rupee logs worst drop in nearly three weeks']);
  });

  it('counts each newsroom once, its newest headline', () => {
    const news = [item('RBI holds rates', 'Reuters'), item('Oil prices rise', 'Reuters'), item('SEBI eases rules', 'Mint')];
    expect(titles(pickMarketHeadlines(news).read)).toEqual(['RBI holds rates', 'SEBI eases rules']);
  });

  it('shows at most three on the index itself, and still reads the rest for the tone', () => {
    const news = [
      ...['A', 'B', 'C', 'D', 'E'].map((source) => item(`Sensex falls, says ${source}`, source)),
      item('SEBI eases rules', 'F'),
    ];
    const { read, shown } = pickMarketHeadlines(news);
    expect(read).toHaveLength(6);
    expect(titles(shown)).toEqual(['Sensex falls, says A', 'Sensex falls, says B', 'Sensex falls, says C', 'SEBI eases rules']);
  });
});
