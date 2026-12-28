# How the scores work

Fin-alysis gives a company two screening scores and one description of its recent
trading. All three are plain arithmetic, written in `lib/metrics/index.ts`. The
page draws the bands from that same code, so the two cannot disagree.

## Business quality and valuation

Each starts from a neutral 50 and is adjusted for published figures.

| Score | Figures |
| --- | --- |
| Business quality | Return on equity (ROE), return on capital employed (ROCE), dividend yield |
| Valuation | P/E and P/B |

| Figure | Points, from most to fewest |
| --- | --- |
| ROE | very high +18, high +8, moderate 0, low −12 |
| ROCE | high +10, moderate 0, low −8 |
| Dividend yield | over 2% +4, otherwise 0 |
| P/E | below the band +15, inside 0, above −8, far above −18 |
| P/B | below the band +10, inside 0, above −8, far above −15 |

- **The label is read off the printed number:** 60 or more is Above the middle, 40 to 59
  is Around the middle, under 40 is Below the middle. The reading at the top averages the
  two scores.
- **The words describe the score, not the shares.** They were Favourable, Mixed and
  Cautious until December 2026. Those read as an opinion on a security, and Fin-alysis is
  an educational project without a SEBI registration, so it gives none.
- **An ordinary company reads 50.** A P/E and a P/B inside their bands add nothing.
- **A missing figure adds nothing and is named.** If a score has no figures at all,
  there is no score. A default of 50 would look like a real, unremarkable reading.
- **Some blanks are findings.** A loss-making company has no P/E, and that costs 18
  points. Negative net worth costs 15 in P/B and 18 in ROE.
- **A P/E under 3 is not a bargain.** The year behind it almost always holds a
  one-off gain, so it adds nothing and the page says what to look for.
- **A close call is named.** Bands are steps, so an ROE of 17.9% and one of 18% can
  score ten points apart. When a step within 5% of an edge would change the reading,
  the page says which figure decides it.

Neither score can reach 0 or 100, and the page draws the range each can reach.

## Sector bands

A P/E of 40 is high for a bank and ordinary for a consumer company. So each figure
is compared with bands for the company's sector. There are 14 sets. The sector
comes from the bundled stock list, and the industry decides where a sector is too
coarse: exchanges, depositories, asset managers and brokers are not banks, and
telecom is not media.

- Six sets (capital markets, telecom, media, chemicals, real estate and textiles)
  were set in December 2026 around each sector's NSE index P/E and P/B, with the
  spacing the general bands have around the Nifty 500.
- ROCE is not scored for banks, because most of a lender's capital is borrowed.
- Agriculture, and any sector that is not recognised, uses the general bands, and
  the page says so.

Two companies in the same band score the same, however far apart they are. TCS with
an ROE of 65% and Infosys with 36% both read "very high". The score says where a figure
falls against its sector, not how good the company is.

## Recent trading

This third card describes how the shares have been trading. A company at its
52-week low can be an excellent business and read low here. So it has words of its
own (Buoyant, Steady, Soft) and is not comparable with the two scores.

It is the average of four readings, each from 0 to 100:

| Reading | Weight | 50 means |
| --- | --- | --- |
| Where the price sits in its 52-week range | 2 | the middle |
| The move over the few sessions before the latest one | 1 | no change |
| The latest session's move | 1 | no change |
| The tone of the headlines | 1 | neutral |

58 or more is Buoyant, 44 to 57 is Steady, and under 44 is Soft.

**Why the middle of the range is 50.** Until December 2026 it was 30, from two
samples taken while the market was falling. Over the 245 sessions to 23 December
2026, the average Nifty 50 share sat at 50% of its 52-week range, moving between 24%
and 71% as the market did. With 30 as the middle, 55% of all readings came out
Buoyant and 21% Soft. With 50, it is 36% and 38%.

**The recent move ends where the latest session starts**, so no session is counted
twice.

**When a price is older than the latest session**, its moves are left out, and the
card says so.

## News tone

- A tone is reported only when at least five headlines were found, and it is called
  positive or negative only when at least three carry a direction. Otherwise the
  card says that there were too few.
- One story counts once, however many publishers carry it. On 34 real lists of
  headlines, 30 of the 196 that the rules kept still repeated a story, and 8 of the
  174 stories were lost to another one. `tests/same-story-real.test.ts` measures it.
- A headline must be about this company. Social posts, headlines that name another
  listed company first, and namesakes ("Titan Minerals") are left out.
- Tone has a direction but no strength: a 2% rise and a collapse count the same.

The [model card](../lib/sentiment/model/README.md) has the accuracy tests, the
limits and how to rebuild the model.
