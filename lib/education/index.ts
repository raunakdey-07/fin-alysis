/**
 * What the "?" buttons say.
 *
 * One rule: an explanation never repeats what is printed beside it. It says
 * what a term means and the one way it misleads, in two sentences a reader will
 * finish. The page carries the figures, the bands and the points; the dialog in
 * the footer carries the full method and its limits.
 */

export type EducationKey =
  | 'roe'
  | 'roce'
  | 'dividendYield'
  | 'peRatio'
  | 'pbRatio'
  | 'scores'
  | 'recentSignals'
  | 'marketMood';

export interface Explanation {
  name: string;
  meaning: string;
  /** How it is most often misread. */
  caution: string;
}

export const EXPLANATIONS: Record<EducationKey, Explanation> = {
  roe: {
    name: 'Return on equity',
    meaning: 'Profit earned on each rupee of shareholders’ money.',
    caution: 'Heavy borrowing can push it up without the business being any stronger.',
  },
  roce: {
    name: 'Return on capital employed',
    meaning: 'Operating profit earned on all the capital in the business, borrowed money included.',
    caution: 'Capital-heavy industries sit lower by nature, so compare it only within a sector.',
  },
  dividendYield: {
    name: 'Dividend yield',
    meaning: 'A year of dividends, as a percentage of the share price.',
    caution: 'A high yield often means the price has fallen, and a dividend can be cut at any time.',
  },
  peRatio: {
    name: 'Price to earnings',
    meaning: 'What the market pays for each rupee of the last twelve months’ profit.',
    caution: 'A low P/E can mean slow growth or trouble rather than a bargain. A loss-making company has none.',
  },
  pbRatio: {
    name: 'Price to book',
    meaning: 'What the market pays for each rupee of net worth in the accounts.',
    caution: 'It says most about banks and asset-heavy companies, and nothing when net worth is negative.',
  },
  scores: {
    name: 'How the scores work',
    meaning:
      'A score starts at 50. Each figure adds or takes away the points printed on the band it falls in. From 60 it reads favourable, and below 40 cautious.',
    caution: 'It does not judge management, the accounts or future returns, and it is not advice.',
  },
  recentSignals: {
    name: 'Recent signals',
    meaning: 'The average of the readings listed here. Above 50 means the shares have been holding up.',
    caution:
      'A good company near its 52-week low scores low. News tone comes from the headlines, not the articles, and can misread one.',
  },
  marketMood: {
    name: 'Market mood',
    meaning:
      'Buoyant when at least six in ten of the companies that moved rose, Soft when at least six in ten fell, and Steady in between.',
    caution: 'It describes one session and says nothing about the next.',
  },
};
