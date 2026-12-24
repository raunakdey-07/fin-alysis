/**
 * The sector bands, as something that can be drawn.
 *
 * The scoring functions compare each figure with its sector's bands, and the
 * page only ever showed the answer. A scale shows the comparison: where the
 * bands start and end, what each zone is worth, and where the figure sits.
 *
 * The thresholds come from the sector profile, but the points in each zone are
 * read back from the scoring functions themselves. There is no second table of
 * points here to drift away from the first.
 */
import type { StockFundamentals } from '@/types';
import {
  BASE_SCORE,
  calculateBusinessQualityScore,
  calculateValuationScore,
  ONE_OFF_PE_BELOW,
  type MetricScore,
  type SectorProfile,
} from '@/lib/metrics';

export type ScaleKey = 'roe' | 'roce' | 'dividendYield' | 'peRatio' | 'pbRatio';
export type ScoreGroup = 'businessQuality' | 'valuation';

export interface ScaleZone {
  from: number;
  to: number;
  /** Points this zone adds to or takes from the score. */
  delta: number;
  /** What a figure in this zone is called, in a few plain words. */
  word: string;
}

export interface FigureScale {
  key: ScaleKey;
  group: ScoreGroup;
  /** The label the scoring functions use for this input. */
  label: string;
  max: number;
  /** Increment for one arrow-key press or drag step. */
  step: number;
  zones: ScaleZone[];
}

const EMPTY: StockFundamentals = {
  symbol: '',
  companyName: '',
  peRatio: null,
  pbRatio: null,
  dividendYield: null,
  eps: null,
  bookValue: null,
  faceValue: null,
  sector: null,
  industry: null,
  roe: null,
  roce: null,
  periodEnd: null,
  fetchedAt: '',
};

function scoreGroup(group: ScoreGroup, fundamentals: StockFundamentals, profile: SectorProfile): MetricScore {
  return group === 'valuation'
    ? calculateValuationScore(fundamentals, profile)
    : calculateBusinessQualityScore(fundamentals, profile);
}

/** The points one figure is worth on its own, asked of the scoring function. */
export function pointsFor(
  scale: Pick<FigureScale, 'key' | 'group' | 'label'>,
  value: number,
  profile: SectorProfile
): number {
  const score = scoreGroup(scale.group, { ...EMPTY, [scale.key]: value }, profile);
  return score.contributions.find((entry) => entry.label === scale.label)?.delta ?? 0;
}

function buildScale(
  shape: Pick<FigureScale, 'key' | 'group' | 'label' | 'step'>,
  stops: number[],
  words: string[],
  max: number,
  profile: SectorProfile
): FigureScale {
  const edges = [0, ...stops, max];
  const zones = words.map((word, index) => {
    const from = edges[index];
    const to = edges[index + 1];
    return { from, to, word, delta: pointsFor(shape, (from + to) / 2, profile) };
  });
  return { ...shape, max, zones };
}

/** Round up to a tidy end for a scale, so its last tick is a round number. */
function tidyMax(value: number): number {
  const unit = value >= 40 ? 10 : value >= 15 ? 5 : value >= 6 ? 2 : 1;
  return Math.ceil(value / unit) * unit;
}

/** Every scored figure's scale for a sector, in the order the page lists them. */
export function figureScales(profile: SectorProfile): FigureScale[] {
  const scales = [
    buildScale(
      { key: 'roe', group: 'businessQuality', label: 'ROE', step: 0.1 },
      [profile.roeWeak, profile.roeHealthy, profile.roeStrong],
      ['Low', 'Moderate', 'High', 'Very high'],
      tidyMax(profile.roeStrong * 1.8),
      profile
    ),
    buildScale(
      { key: 'roce', group: 'businessQuality', label: 'ROCE', step: 0.1 },
      [profile.roceWeak, profile.roceStrong],
      ['Low', 'Moderate', 'High'],
      tidyMax(profile.roceStrong * 1.8),
      profile
    ),
    buildScale(
      { key: 'dividendYield', group: 'businessQuality', label: 'Dividend yield', step: 0.05 },
      [2],
      ['Up to 2%', 'Over 2%'],
      6,
      profile
    ),
    buildScale(
      { key: 'peRatio', group: 'valuation', label: 'P/E', step: 0.1 },
      [ONE_OFF_PE_BELOW, profile.peLow, profile.peFair, profile.peHigh],
      ['Too low to compare', 'Below the band', 'In range', 'Above the band', 'Well above'],
      tidyMax(profile.peHigh * 1.3),
      profile
    ),
    buildScale(
      { key: 'pbRatio', group: 'valuation', label: 'P/B', step: 0.05 },
      [profile.pbLow, profile.pbFair, profile.pbHigh],
      ['Below the band', 'In range', 'Above the band', 'Well above'],
      tidyMax(profile.pbHigh * 1.3),
      profile
    ),
  ];
  return profile.scoresRoce === false ? scales.filter((scale) => scale.key !== 'roce') : scales;
}

/**
 * The zone a figure falls in.
 *
 * Chosen by its points rather than by comparing edges again, because the
 * scoring functions treat some edges as inclusive and others not: a P/E of
 * exactly 20 is in range, while an ROE of exactly 22 is very high.
 */
export function zoneFor(scale: FigureScale, value: number, profile: SectorProfile): ScaleZone {
  const points = pointsFor(scale, value, profile);
  const candidates = scale.zones.filter((zone) => zone.delta === points);
  return (
    candidates.find((zone) => value >= zone.from && value <= zone.to) ??
    (value > scale.max ? scale.zones[scale.zones.length - 1] : scale.zones[0])
  );
}

/** Where a figure sits along its scale, 0 to 100, pinned to the ends. */
export function positionOn(scale: Pick<FigureScale, 'max'>, value: number): number {
  return Math.max(0, Math.min(100, (value / scale.max) * 100));
}

/**
 * The lowest and highest score a group can reach.
 *
 * Neither end is 0 or 100: with every figure at its best, business quality
 * stops at 82. Without this, 82 reads as eighteen points short of something.
 *
 * The low end is asked of the scoring function with a loss and negative equity,
 * because those cost more than the worst band drawn on the scale.
 */
export function reachableRange(group: ScoreGroup, profile: SectorProfile): { low: number; high: number } {
  const worst = scoreGroup(
    group,
    { ...EMPTY, eps: -1, bookValue: -1, roce: 0, dividendYield: 0 },
    profile
  );
  const high = figureScales(profile)
    .filter((scale) => scale.group === group)
    .reduce((sum, scale) => sum + Math.max(...scale.zones.map((zone) => zone.delta)), BASE_SCORE);
  return { low: worst.score ?? BASE_SCORE, high };
}
