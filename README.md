# Fin-alysis

[![CI](https://github.com/raunakdey-07/fin-alysis/actions/workflows/ci.yml/badge.svg)](https://github.com/raunakdey-07/fin-alysis/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0f766e.svg)](LICENSE)

Read an NSE company from published numbers.

**Live: [fin-alysis.vercel.app](https://fin-alysis.vercel.app)**. Try
[ITC](https://fin-alysis.vercel.app/?symbol=ITC),
[TCS](https://fin-alysis.vercel.app/?symbol=TCS),
[HDFC Bank](https://fin-alysis.vercel.app/?symbol=HDFCBANK) or
[Vodafone Idea](https://fin-alysis.vercel.app/?symbol=IDEA).

[![Fin-alysis: read an NSE company from published numbers](https://fin-alysis.vercel.app/opengraph-image)](https://fin-alysis.vercel.app)

Built with Next.js 16, React 19, TypeScript and Tailwind CSS 4, tested with
Vitest, and deployed on Vercel. Prices come from Yahoo Finance, the Sensex's
official close from BSE, company figures from Screener.in, and headlines from
Google News.

Fin-alysis pulls a share price with the timestamp the exchange recorded it, the
valuation and return figures a public company page actually publishes, and
recent headlines. It compares those figures against sector bands and says what
it found. It is an educational research tool, not financial advice, and it does
not recommend buying or selling anything.

## What it shows

- **The market, on the front page.** The Nifty 50 and the Sensex with the line
  each drew through the session, every Nifty 50 company marked on one rule by its
  move, the five biggest gainers and losers among them, and market headlines.
  The mood is a count of how many rose and fell. It says whether the market is
  trading or closed, and the time the prices were recorded.
- **A price with a timestamp.** Every price says whether it is live, served
  from a short cache, a scheduled end-of-day close, or the last price retrieved
  while the live source was failing. A stale price is never dressed up as a
  current one.
- **Business quality and valuation scores.** Built from published P/E, P/B,
  ROE, ROCE and dividend yield, compared against ranges for the company's
  sector. A figure that was not published contributes nothing and is named as
  missing. If nothing a score needs was published, no score is shown.
- **Each figure on its sector's scale.** The bands are drawn, with the points each
  one is worth, and every score is written out as a sum. Drag a marker to try
  another number: the scores recalculate through the same functions, and a tried
  number is never shown as a published one.
- **Recent signals.** Where the price sits in its 12-month range, how it has
  moved over the sessions before the latest one, the day's move, and the tone of retrieved
  headlines. It answers a different question from the two screening cards and
  uses different words, because it describes a position rather than judging the
  company. It is not comparable with the other two. No tone is reported at all
  when fewer than five articles matched, and the tone reads neutral when fewer
  than three of them carry a direction either way.
- **A data status note.** The time of the price is stated in the open, because that
  is what you need before trusting it. The sources and the period the company
  figures cover are behind the "?". A degraded source is always stated in the open.
- **Each fact once.** A "?" explains a term in two sentences and never repeats the
  figures beside it.
- **Three links to the primary sources** for every company: the Screener.in page
  the figures are read from, the Yahoo Finance profile, and the company's NSE
  page, which carries its announcements, results and filings. There is no BSE
  link, because BSE addresses companies by a scrip code the stock list does not
  carry.

## What it does not do

- It does not estimate intrinsic value or a fair price.
- It does not measure management quality, competitive advantage, or accounting
  quality.
- It does not measure growth. The company pages Fin-alysis reads publish one
  figure at a time, and none of them is a growth series.
- It does not give a recommendation, a target, or a probability of anything.

## Coverage

Fin-alysis covers the companies on NSE's main equity list, held in
`data/stocks.json`: 2,651 after the 7 Dec 2026 sync. SME platform listings are
not included. The list is refreshed from NSE every week (see
[Maintenance](#maintenance)), so a new listing arrives within about a week, once
the sync's PR is merged. Within that set, figures are available only for
companies the source pages cover, so some symbols will return a price but no
company figures. The page says which happened.

## Sources

| Data | Source | Refresh |
| --- | --- | --- |
| Share price | Yahoo Finance chart API | 30 minutes, per instance |
| Company figures | Screener.in public company page: consolidated view when the company has one, standalone otherwise | 1 day, shared by all servers, then refreshed behind the stored copy |
| Index levels and Nifty 50 moves | Yahoo Finance chart and batch APIs | 1 minute while trading, 5 minutes after the close |
| Sensex official close | BSE's daily index file | once a session, after the close |
| Headlines | Google News RSS | 1 hour for a company, 15 minutes for the market, per instance |
| End-of-day close | Redis snapshot, written by a scheduled job | rotating slice, weekdays |
| Nifty 50 members | NSE index list, stored in `data/nifty50.json` | with the ticker list |
| Ticker list | NSE equity list, stored in `data/stocks.json`; new listings classified from their Screener.in page | weekly, through a reviewed PR |

Caching is per server instance, not shared. A cold instance always pays the
full upstream cost.

## Local setup

Requires Node 22 (see `engines` in `package.json`). This project uses pnpm.

```bash
pnpm install
cp .env.example .env.local   # then fill it in
pnpm dev
```

Open http://localhost:3000.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, checks, and pull request
workflow.

### Environment variables

Copy `.env.example` and set the values you need. Only the first is required.

| Variable | Required | Purpose |
| --- | --- | --- |
| `CRON_SECRET` | For the snapshot job | Bearer token the job requires. If it is unset the job returns 503 rather than running open. |
| `KV_REDIS_URL` | For the snapshot job | Redis used to store the end-of-day close snapshot. Without it, prices fall back to a cache-only policy. `REDIS_URL` is accepted as an alias. |
| `NEXT_PUBLIC_SITE_URL` | Optional | Canonical URL used for metadata, robots and sitemap. Defaults to `https://fin-alysis.vercel.app`. |

Vercel cron requests automatically send `CRON_SECRET` as an
`Authorization: Bearer` header when that variable is set, so the scheduled job
authenticates without any header a client could forge.

## Scripts

```bash
pnpm dev            # development server
pnpm build          # production build
pnpm start          # serve the production build
pnpm lint           # eslint
pnpm typecheck      # tsc --noEmit
pnpm test           # vitest
pnpm stocks:sync    # refresh data/stocks.json from NSE
pnpm stocks:validate # validate the dataset
```

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/metrics?symbol=RELIANCE` | Price, company figures, scores, verdict, provenance |
| `GET /api/market` | Nifty 50, Sensex, and the move of every Nifty 50 company |
| `GET /api/nse/quote?symbol=RELIANCE` | Price only |
| `GET /api/nse/search?q=hdfc` | Ticker and company-name search, local dataset only |
| `GET /api/news?symbol=RELIANCE` | Headlines and tone, or direct source links when none were retrieved. Without a symbol, market headlines. |
| `GET /api/cron/update-prices` | Refreshes a slice of the end-of-day snapshot. Requires `Authorization: Bearer $CRON_SECRET`. |

Every route rate limits per client, and every route that takes a symbol
rejects anything outside the covered dataset before making an upstream request.
On Vercel the client is the address the platform reports. Elsewhere, set
`TRUSTED_PROXY_HOPS` to the number of proxies you run that append to
`X-Forwarded-For`; left unset, forwarding headers are the client's own words, so
they are ignored and all clients share one limit.

### How the page stays quick, and within the limits

- **Each answer is shown when it arrives.** Prices do not wait for the news.
- **The first requests leave with the document**, before the app's script has
  loaded (`components/home/early-requests.ts`).
- **The CDN answers from its last copy** for up to a day and fetches a new one
  behind it. A reader never waits for a provider to see a page someone has
  opened that day. The page marks an old copy as the last reading and replaces it
  within seconds.
- **The tab keeps what it has read.** Going back to a page shows it at once and
  asks for nothing inside two minutes (one for the market, five for headlines).
- **A rate-limited page asks once more by itself** when it is allowed to.
- **Google News gets one search**, by company name. The second, by ticker, is
  sent only when the first leaves places empty.
- **The browser never downloads the stock list.** Search runs on the server. A
  test follows the page's imports to keep it that way.

## How the scores work

The two screening cards each start from a neutral 50 and adjust it for published
figures:

- **Business quality**: ROE against the sector band, ROCE against the sector
  band, and dividend yield.
- **Valuation**: P/E and P/B against the sector bands.

Sector bands come from the company's sector in the bundled stock list, or from
Screener.in's classification for a company the list does not cover. A few
industries get their own bands where the sector is too coarse: exchanges,
depositories, AMCs and brokers (capital markets), telecom against media, and
real estate. There are 14 sets of bands. The six added in December 2026
(capital markets, telecom, media, chemicals, real estate, textiles) are set
around each sector's NSE index P/E and P/B, with the same spacing the general
bands have around the Nifty 500. Agriculture, and any sector that is not
recognised, uses the general-market bands, and the page says so.

A published figure moves the score. A missing one does not. If no figure a
score needs was published, the score is absent rather than 50, because a neutral
score is indistinguishable from a real, unremarkable reading. A figure that was
published but cannot be read, such as the P/E of a loss-making company,
contributes nothing and says so in its own line.

The label is read off the number printed beside it, so the two can never
disagree: 60 or above is Favourable, 40 to 59 is Mixed, below 40 is Cautious.

### The third card is not a screening score

**Recent signals** answers a different question. It describes where the price
sits and how it has been moving, not what the company is worth, so it is
labelled Buoyant, Steady or Soft rather than Favourable, Mixed or Cautious, and
its number is not comparable with the other two. A company resting on its
52-week low can be an excellent business and read Soft here.

It also starts from 50 and takes four inputs: position in the 12-month range,
the move over the last few sessions, today's move, and the tone of retrieved
headlines. Range position carries double weight, because it is the slowest and
most informative of the four. The recent move ends at the previous session's
close, where today's move starts, so no session is counted twice whether the
market is open or closed.

The range term is centred on 30, not on the arithmetic midpoint of 50. A
company's 52-week high and low are set at different times, so a falling stock
has its low set recently and sits in the bottom of its own range. Measured
across 39 live large caps, raw range position averaged about 30 with 85% of
names below the midpoint, so a score built on 50 sat around 38 and was largely
that one term rescaled. Centring on the observed value is what makes 50 mean
"an ordinary stock on an ordinary day".

**That 30 is the one number here that is a market assumption rather than a
measurement about the company.** It was measured rather than guessed, but it
drifts as the market's own distribution drifts, and it should be re-measured
rather than trusted.

## Maintenance

The stock list (`data/stocks.json`) is refreshed from NSE's equity list every
Monday at 06:53 IST by `.github/workflows/stocks-sync.yml`, and can be run any
time from the Actions tab ("Stock list sync" → "Run workflow"). It never pushes
to main. It runs `stocks:validate`, `typecheck` and `test`, then opens or
updates one PR from `automation/stocks-sync` listing what was added, removed or
could not be given a sector. A company renamed under the same symbol keeps its
old name as a search alias; one that changed symbol shows as removed and added.

- **New listings.** Each one gets its NSE industry from its Screener.in page,
  and the sector the list already uses for that industry. A company with no
  recognisable sector is filed under "Other" and named in the PR, so it can be
  given one in `SECTOR_OVERRIDES` in `scripts/sync-nse-symbols.mjs`.
- **Safety.** If NSE's list comes back under 90% of the current one, nothing is
  written.
- **Nifty 50.** The same run refreshes `data/nifty50.json`, which NSE changes in
  March and September. If that file cannot be read, the PR or the run's log says
  so and the old list stays.
- **Settings.** It needs "Allow GitHub Actions to create and approve pull
  requests" under Settings → Actions → General. It only creates PRs.
- **CI.** GitHub does not start CI on a PR opened by a workflow. Close and
  reopen the PR to run it.

To run it by hand:

```bash
pnpm run stocks:sync --dry-run   # show what would change
pnpm run stocks:sync             # update data/stocks.json
pnpm run stocks:validate
```

The snapshot job walks a bounded slice of the universe each run and merges it
into the stored snapshot, because a full sweep does not fit in a single
serverless invocation. Configure it in `vercel.json`:

```json
{ "crons": [{ "path": "/api/cron/update-prices", "schedule": "45 10 * * 1-5" }] }
```

A slice of 300 out of roughly 2,600 symbols means a full sweep takes about nine
runs. The slice is chosen by calendar day while the job runs only on weekdays,
so for now a symbol can go up to a month between refreshes (#57). A close older
than three weeks is not used. That window is enforced per symbol rather than on
the snapshot as a whole:
because each run merges into the same record, the snapshot's own timestamp is
when the *newest* symbol in it was captured, and a symbol that keeps failing
would otherwise keep serving a quote far older than that. A quote with no
readable capture time is refused rather than assumed fresh. The page always
labels this value as an end-of-day close and never as a live price.

## Checking that the data still arrives

The one failure this repository cannot detect on its own is a provider quietly
changing shape. If Screener.in alters its markup, the parser returns nothing for
every company, the site keeps serving pages, and every test still passes,
because the tests read stored fixtures rather than the provider. Company
figures would disappear site-wide with nothing reporting it.

`pnpm run check:providers` is the check that would catch it. It fetches real
pages and runs them through the real parser and the real validator, and fails
if coverage drops. It is deliberately excluded from `pnpm test` and from CI: a
suite that goes red because a third-party site is having a bad day trains
people to ignore red, and CI would be testing the internet rather than this
code. Run it after anything odd is seen on the site.

`.github/workflows/live-check.yml` asks the deployed site itself every weekday,
after the close: are the settings there, and do a price, company figures and news
arrive? When one is missing it opens an issue, and closes it once the data is
back. `node scripts/check-live-site.mjs` runs the same check by hand.

Company figures are stored for a day and refreshed behind the stored copy, so a
provider that changes its markup today keeps being answered from old readings.
The weekday check looks at when the figures were read for that reason: the first
request makes the site read them again, and if they are still old when it asks a
second time, reading them has stopped working.

## Local platform

The container, the local Kubernetes cluster, the Prometheus and Grafana setup,
the Helm chart and the Terraform configuration live in [`deploy/`](deploy/README.md).
That document also has a "Verified / Not verified" section, which is the part
worth reading before trusting any of it.

Everything there is local and free: no cloud account, no trial, no paid API and
no hosted monitoring.

To run the container on its own:

```bash
deploy/scripts/fetch-tools.sh     # one-off: kind, kubectl, helm, terraform
deploy/scripts/build.sh
deploy/scripts/run-local.sh       # http://localhost:3500
```

## Deployment

Deployed on Vercel. One setting is not in the repository and has to be right,
because nothing here can enforce it:

**The Install Command must be pnpm, or unset so Vercel uses the lockfile.**

A Vercel build of this project was observed running `npm install` after
correctly detecting `pnpm-lock.yaml` and `packageManager: pnpm@10.28.1`. npm
ignores `pnpm-lock.yaml` entirely: it resolves the caret ranges fresh from the
registry and writes its own `package-lock.json`, so the tree that deploys is
not the tree CI proved with `--frozen-lockfile`, and it can change without any
commit. It was also the direct cause of a failed build, because npm could not
reconcile a restored build cache against a changed `package.json`.

If a build log says `Running "install" command: npm install`, the deployment is
not reproducible. Fix it in the Vercel project's Settings, and confirm by
reading the build log rather than assuming.

The Node runtime is pinned to 22, matching CI, rather than a `>=` range that
Vercel would silently bump on a future major.

## Known limitations

- Gainers and losers are among the Nifty 50, not all of NSE. A whole-market list
  is mostly very small companies at their daily price limit.
- While the market trades, the Sensex is about 15 minutes behind, because Yahoo
  Finance gets BSE's levels late. The Nifty 50 is not. The page gives the time
  of the Sensex beside it. BSE's own live level is not used, because BSE does
  not license live levels for open websites.
- An auction after the last trade sets the official close. Yahoo Finance takes
  it for the Nifty 50 but not for the Sensex: on 22 Dec 2026 it kept 82,756.25
  against BSE's 82,831.56. So the Sensex's close is read from the file BSE
  publishes after each session. Until that file is out, the page shows the last
  traded level and says so.
- **The screening scores are banded, so they are coarse.** A figure inside a
  band contributes a fixed amount, which means two companies in the same band
  score identically however far apart their actual figures are. TCS at ROE 65%
  and Infosys at ROE 36% both read as "strong against the band" and both score
  82 for business quality. That is the design, not a fault: the score answers
  "where does this sit against its sector", not "how good is this company". The
  published figures are on the card, and they are where the difference shows.
- Headline tone is a small language model's reading of the headline, not of the
  article. On 2,450 Indian financial headlines labelled by people it reads 82%
  correctly, against 58% for the word list it replaced, and it reads 2.2% as
  the opposite of what they say. Newer headlines are harder: 76% on 185 from
  December 2026. The [model card](lib/sentiment/model/README.md) has the tests,
  the limits and how to rebuild it. If the model cannot load, the word list
  reads the headlines instead and the page says so.
- A tone needs at least five retrieved articles before it is reported at all,
  and at least three of those carrying a direction before it will call one
  either way. Below that it reports neutral, which means thin coverage rather
  than a balanced news picture, and the card says which it was.
- Headline tone cannot measure intensity. A 2% rise and a collapse score the
  same. It says which way a headline points, not how hard, and nothing about
  what the share price will do next.
- Headlines are matched to a company by its name, not read. Some are left out
  before the tone is counted: posts from social sites, headlines or sources in
  a script other than Latin (tone is read in English), and headlines that name
  another listed company first, unless this company's own shares are the
  subject ("Happiest Minds shares fall after ITC deal" is not ITC news). A
  headline that names the other company only in a single word, or only after
  this one, is still counted.
- A company with a one-word name is matched when a market word sits beside the
  name ("Titan shares") or when the headline opens with it and says what it did
  ("Titan raises ₹2,275 crore"). "Titan Minerals" is another company and is left
  out. A headline that mentions such a company only later on is missed.
- One story is shown and counted once, however many publishers carry it. Copies
  are found by the unusual words they share within three days, so two versions
  told in different words can both appear.
- P/B is derived from the current price and the book value on the company page,
  and that page is cached for a day. The ratio is therefore consistent with
  the P/E printed beside it, but not with the live price at the top of the page.
- A failed request is retried once automatically, so the page does not depend on
  the reader pressing anything.
- EPS comes from the latest populated fiscal-year column, excluding trailing
  twelve months (TTM), and the reporting date shown with the figures is the
  date of that same column. Stock P/E is the provider's published TTM ratio.
  Figures reflect the values reported by the source at retrieval and are not
  adjusted for later restatements.
- Company figures are consolidated (the listed company plus its subsidiaries)
  whenever Screener.in offers a consolidated view, and standalone otherwise. The
  data status note says which. For a group, standalone figures describe the
  parent alone: Reliance's standalone P/E is close to double its consolidated
  one. If a consolidated page exists but cannot be read, the standalone figures
  are shown with a warning and the consolidated page is tried again within hours.
- Screener.in does not publish a debt-to-equity figure on the pages Fin-alysis
  reads, so leverage is not shown and is not scored.
- The cache is per instance, so upstream request volume scales with traffic.
- There is one theme, on purpose. The palette is defined in `app/globals.css`, and
  components only use those names.

## License

MIT, see [LICENSE](LICENSE).
