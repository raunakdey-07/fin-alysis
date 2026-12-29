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

Every set follows one rule, and `tests/band-evidence.test.ts` checks it.

**P/E and P/B** lie around the sector's own NSE index. NSE publishes both figures for
[every index, every day](https://archives.nseindia.com/content/indices/ind_close_all_24122026.csv).
The table has the middle value of six dates between 31 October 2025 and 24 December 2026,
because one day can mislead: the P/E of Nifty Pharma went from 34 to 51 in that time.

| Set | Its index | P/E | P/B | P/E bands | P/B bands |
| --- | --- | --- | --- | --- | --- |
| Banking and financials | Nifty Financial Services | 16.7 | 2.68 | 12, 28, 43 | 1.7, 5.2, 8.7 |
| Technology | Nifty IT | 20.1 | 5.61 | 14, 33, 52 | 3.6, 10.9, 18.2 |
| Consumer | Nifty India Consumption | 38.8 | 7.51 | 27, 64, 101 | 4.9, 14.6, 24.4 |
| Pharma and healthcare | Nifty Healthcare | 41 | 5.52 | 29, 68, 107 | 3.6, 10.8, 17.9 |
| Industrials, autos, cement | Middle of five: Capital Goods, Auto, Cement, Construction, Transportation & Logistics | 29.8 | 4.46 | 21, 49, 77 | 2.9, 8.7, 14.5 |
| Energy and utilities | Nifty Energy | 14.9 | 2.28 | 10, 25, 39 | 1.5, 4.4, 7.4 |
| Metals and mining | Nifty Metal | 18.3 | 2.71 | 13, 30, 48 | 1.8, 5.3, 8.8 |
| Capital markets | Nifty Capital Markets | 45.2 | 12.12 | 32, 75, 118 | 7.9, 23.6, 39.4 |
| Telecom | P/E estimated, P/B of Nifty Telecommunications | 32 | 7.85 | 22, 53, 83 | 5.1, 15.3, 25.5 |
| Media | Nifty Media | 37.2 | 1.65 | 26, 61, 97 | 1.1, 3.2, 5.4 |
| Chemicals | Nifty Chemicals | 40.7 | 4.11 | 28, 67, 106 | 2.7, 8, 13.4 |
| Real estate | Nifty Realty | 37.3 | 3.9 | 26, 62, 97 | 2.5, 7.6, 12.7 |
| Textiles | P/E estimated, P/B of Nifty 500 | 32 | 3.47 | 22, 53, 83 | 2.3, 6.8, 11.3 |
| General | Nifty 500 | 23.2 | 3.47 | 16, 38, 60 | 2.3, 6.8, 11.3 |

- **The three numbers of a band** are 0.7, 1.65 and 2.6 times the index's P/E, and 0.65,
  1.95 and 3.25 times its P/B. Under the first is "below", up to the second is "inside",
  and over the third is "far above". So a company valued like its index scores 50.
- **The spacing is a judgement.** It is the same for every sector, but no source gives it.
- **Two P/Es are estimates.** One-off gains flatter the P/E of the telecom index (14), and
  NSE has no index for textiles.
- **The bands do not follow the market by themselves.** They are reviewed by hand, so a
  sector that has become cheap reads cheap until then.

**ROE and ROCE** have the same bands in most sectors, because what equity costs does not
depend on the sector: very high from 18%, high from 12% and low under 8% for ROE; high
from 15% and low under 10% for ROCE. An index's P/B divided by its P/E is its ROE. For
the Nifty 500 that is 15%. Three sectors need little capital and earn clearly more, so
they have their own bands:

| Set | ROE of its index | ROE bands | ROCE bands |
| --- | --- | --- | --- |
| Technology, capital markets | 27% | 14%, 20%, 30% | 18%, 26% |
| Consumer | 19% | 10%, 15%, 22% | 12%, 20% |

NSE publishes no ROCE, so those bands are a judgement. They sit a little under the ones
for ROE.

Until 29 December 2026, eight sets had no source. Those for metals, pharma, consumer and
industrial companies were well below what these sectors trade at. A company valued like
the metal index scored 34 against its own sector, and now it scores 50.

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
